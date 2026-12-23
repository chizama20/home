import { describe, expect, it, vi } from "vitest";

import {
  addedText,
  dnrOrder,
  documentDates,
  documentName,
  fetchResidentFile,
  fileFetchError,
  fileProblem,
  fileSize,
  groupDocuments,
  MAX_FILE_BYTES,
  safeBlob,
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

  it("finds the DNR order", () => {
    expect(dnrOrder([doc("a", "other", "2026-01-01"), doc("d", "dnrOrder", "2026-01-01")])?.documentId).toBe("d");
    expect(dnrOrder([])).toBeNull();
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
