import { describe, expect, it, vi } from "vitest";

import {
  addedText,
  blobSession,
  dnrOrder,
  documentDates,
  documentInSentence,
  documentName,
  documentNoun,
  fetchResidentFile,
  fileFetchError,
  fileProblem,
  fileSize,
  groupDocuments,
  MAX_FILE_BYTES,
  newestPerType,
  safeBlob,
  viewerMode,
} from "./documents";

describe("naming and dates", () => {
  it("names by title, else type", () => {
    expect(documentName({ type: "careAgreement", title: null })).toBe("Resident care agreement");
    expect(documentName({ type: "other", title: "Guardianship letters" })).toBe("Guardianship letters");
  });

  it("shows the next due date for annual forms only", () => {
    expect(documentDates({ type: "careAgreement", completedOn: "2026-12-01" })).toBe(
      "Signed Dec 1, 2026 · Next due Dec 1, 2027",
    );
    expect(documentDates({ type: "dnrOrder", completedOn: "2026-12-01" })).toBe("Signed Dec 1, 2026");
    expect(addedText("healthAppraisal", "2024-02-29")).toBe("Added. Next due Feb 28, 2025.");
    expect(addedText("other", "2026-12-01")).toBe("Added.");
  });

  it("keeps acronyms and typed titles mid-sentence", () => {
    expect(documentNoun("dnrOrder")).toBe("the DNR order");
    expect(documentNoun("careAgreement")).toBe("the resident care agreement");
    expect(documentInSentence({ type: "dnrOrder", title: null })).toBe("DNR order");
    expect(documentInSentence({ type: "other", title: "POA letter" })).toBe("POA letter");
  });

  it("reads sizes", () => {
    expect(fileSize(830 * 1024)).toBe("830 KB");
    expect(fileSize(2.4 * 1024 * 1024)).toBe("2.4 MB");
  });
});

describe("the upload pre-check", () => {
  it("accepts PDF, JPG and PNG up to 15 MB, by type not name", () => {
    expect(fileProblem({ size: 1000, type: "application/pdf" })).toBeNull();
    expect(fileProblem({ size: MAX_FILE_BYTES, type: "image/png" })).toBeNull();
    expect(fileProblem({ size: MAX_FILE_BYTES + 1, type: "image/jpeg" })).toBe("Use a PDF, JPG or PNG under 15 MB.");
    expect(fileProblem({ size: 1000, type: "image/heic" })).not.toBeNull();
    expect(fileProblem({ size: 1000, type: "" })).not.toBeNull();
    expect(fileProblem({ size: 0, type: "application/pdf" })).not.toBeNull();
  });
});

describe("grouping", () => {
  const doc = (documentId: string, type: "careAgreement" | "other" | "dnrOrder", completedOn: string, voided = false) => ({
    documentId,
    type,
    title: null,
    completedOn,
    voidedAt: voided ? 1 : null,
  });

  it("keeps the newest of a type current, older ones earlier, removed apart", () => {
    const { groups, removed } = groupDocuments([
      doc("c2", "careAgreement", "2026-12-01"),
      doc("c1", "careAgreement", "2025-12-01"),
      doc("o1", "other", "2026-06-01"),
      doc("o2", "other", "2026-05-01"),
      doc("x", "careAgreement", "2026-11-01", true),
    ]);
    expect(groups.map((g) => [g.type, g.current.map((d) => d.documentId), g.earlier.map((d) => d.documentId)])).toEqual([
      ["careAgreement", ["c2"], ["c1"]],
      ["other", ["o1", "o2"], []],
    ]);
    expect(removed.map((d) => d.documentId)).toEqual(["x"]);
  });

  it("finds the newest DNR order by date signed, whatever the list order", () => {
    expect(dnrOrder([doc("a", "other", "2026-01-01"), doc("d", "dnrOrder", "2026-01-01")])?.documentId).toBe("d");
    expect(dnrOrder([doc("old", "dnrOrder", "2025-03-01"), doc("new", "dnrOrder", "2026-02-01")])?.documentId).toBe("new");
    expect(dnrOrder([])).toBeNull();
  });

  it("sorts each type by date signed before picking the current one", () => {
    const { groups } = groupDocuments([doc("c1", "careAgreement", "2025-12-01"), doc("c2", "careAgreement", "2026-12-01")]);
    expect(groups[0].current.map((d) => d.documentId)).toEqual(["c2"]);
  });

  it("shows staff the newest of each type, and every other document", () => {
    const shown = newestPerType([
      doc("d1", "dnrOrder", "2025-01-01"),
      doc("o1", "other", "2026-01-01"),
      doc("d2", "dnrOrder", "2026-03-01"),
      doc("o2", "other", "2025-06-01"),
    ]);
    expect(shown.map((d) => d.documentId)).toEqual(["d2", "o1", "o2"]);
  });
});

describe("fetching a file", () => {
  const input = {
    siteUrl: "https://example.convex.site/",
    orgId: "org1",
    documentId: "doc1",
    disposition: "inline" as const,
    contentType: "application/pdf" as const,
  };
  const pdf = () => new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), { status: 200, headers: { "Content-Type": "text/html" } });

  it("posts ids in the body with the bearer token, and types the Blob itself", async () => {
    const fetchImpl = vi.fn(async () => pdf());
    const result = await fetchResidentFile({ ...input, getToken: async () => "t1", refreshToken: async () => "t2", fetchImpl });
    expect(result.ok && result.blob.type).toBe("application/pdf");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://example.convex.site/resident-files");
    expect(init.method).toBe("POST");
    expect(init.cache).toBe("no-store");
    expect(init.credentials).toBe("omit");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer t1");
    expect(JSON.parse(init.body as string)).toEqual({ orgId: "org1", documentId: "doc1", disposition: "inline" });
  });

  it("refreshes the token once on 401, then succeeds", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 })).mockResolvedValueOnce(pdf());
    const refreshToken = vi.fn(async () => "t2");
    const result = await fetchResidentFile({ ...input, getToken: async () => "t1", refreshToken, fetchImpl });
    expect(result.ok).toBe(true);
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect((fetchImpl.mock.calls[1][1].headers as Record<string, string>).Authorization).toBe("Bearer t2");
  });

  it("refreshes first when there is no token at the start", async () => {
    const fetchImpl = vi.fn(async () => pdf());
    const refreshToken = vi.fn(async () => "t2");
    const result = await fetchResidentFile({ ...input, getToken: async () => null, refreshToken, fetchImpl });
    expect(result.ok).toBe(true);
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("stops after one refresh when the server still says 401", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 401 }));
    const refreshToken = vi.fn(async () => "t2");
    const result = await fetchResidentFile({ ...input, getToken: async () => "t1", refreshToken, fetchImpl });
    expect(result).toEqual({ ok: false, failure: 401 });
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("reports a refresh that fails instead of hanging", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 401 }));
    const refreshToken = vi.fn(async () => Promise.reject(new Error("offline")));
    const result = await fetchResidentFile({ ...input, getToken: async () => "t1", refreshToken, fetchImpl });
    expect(result).toEqual({ ok: false, failure: "network" });
  });

  it("reports a body that can't be read instead of hanging", async () => {
    const broken = new Response(null, { status: 200 });
    broken.arrayBuffer = () => Promise.reject(new TypeError("aborted"));
    const fetchImpl = vi.fn(async () => broken);
    const result = await fetchResidentFile({ ...input, getToken: async () => "t1", refreshToken: async () => "t2", fetchImpl });
    expect(result).toEqual({ ok: false, failure: "network" });
  });

  it("retries a network error once, then reports it", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const result = await fetchResidentFile({ ...input, getToken: async () => "t1", refreshToken: async () => "t2", fetchImpl });
    expect(result).toEqual({ ok: false, failure: "network" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not retry other refusals", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 415 }));
    const result = await fetchResidentFile({ ...input, getToken: async () => "t1", refreshToken: async () => "t2", fetchImpl });
    expect(result).toEqual({ ok: false, failure: 415 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("maps refusals to plain words", () => {
    expect(fileFetchError(401, false)).toBe("Your session has ended. Sign in again.");
    expect(fileFetchError(415, true)).toBe("This file is damaged. Upload it again.");
    expect(fileFetchError(415, false)).toBe("This document can't be opened.");
    expect(fileFetchError(404, true)).toBe("This document can't be opened.");
    expect(fileFetchError("network", true)).toMatch(/connection/);
  });

  it("never builds a Blob of a type outside the allow-list", () => {
    expect(() => safeBlob(new ArrayBuffer(1), "text/html")).toThrow();
  });
});

describe("showing a file", () => {
  it("frames PDFs only on wide screens and never frames images", () => {
    expect(viewerMode("application/pdf", true)).toBe("frame");
    expect(viewerMode("application/pdf", false)).toBe("newTab");
    expect(viewerMode("image/png", true)).toBe("image");
    expect(viewerMode("image/jpeg", false)).toBe("image");
  });

  it("revokes the URL and closes the tab together, once", () => {
    const urls = { createObjectURL: vi.fn(() => "blob:one"), revokeObjectURL: vi.fn() };
    const tab = { close: vi.fn() };
    const session = blobSession(new Blob(["x"], { type: "application/pdf" }), urls);
    expect(session.url).toBe("blob:one");
    session.attachTab(tab);
    session.close();
    session.close();
    expect(urls.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(urls.revokeObjectURL).toHaveBeenCalledWith("blob:one");
    expect(tab.close).toHaveBeenCalledTimes(1);
  });

  it("revokes even when no tab was opened (frames, images, a blocked pop-up)", () => {
    const urls = { createObjectURL: vi.fn(() => "blob:two"), revokeObjectURL: vi.fn() };
    const session = blobSession(new Blob(["x"], { type: "image/png" }), urls);
    session.attachTab(null);
    session.close();
    expect(urls.revokeObjectURL).toHaveBeenCalledWith("blob:two");
  });
});
