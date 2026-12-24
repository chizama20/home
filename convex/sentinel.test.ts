/// <reference types="vite/client" />
// Proves the sentinel helper finds markers in every channel it claims to
// scan, so a resident suite that passes it really is clean.
import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";
import {
  captureConsole,
  captureError,
  expectNoSentinel,
  findMarkers,
  marker,
  SENTINEL,
  sentinelLeaks,
} from "./sentinel.helpers";
import { newTest, seed } from "./test.helpers";

describe("findMarkers", () => {
  test("walks objects, arrays, Errors and ConvexError data", () => {
    expect(marker("allergies")).toBe(`${SENTINEL}-allergies`);
    expect(findMarkers({ a: [1, { b: marker("x") }] })).toEqual(["a[1].b"]);
    expect(findMarkers(new Error(`oops ${marker("x")}`))).toEqual([".message"]);
    expect(findMarkers(new ConvexError({ code: "CONFLICT", message: "Fine", name: marker("x") }))).toContain(".data.name");
    expect(findMarkers({ dob: "1901-02-03" }, ["1901-02-03"])).toEqual(["dob"]);
    expect(findMarkers({ clean: "text", n: 5, none: null })).toEqual([]);
  });
});

describe("sentinelLeaks", () => {
  test("a clean database, console and error list pass", async () => {
    const t = newTest();
    await seed(t);
    const output = captureConsole();
    try {
      console.warn("nothing to see");
      await expectNoSentinel(t, { console: output, errors: [new Error("fixed text")] });
    } finally {
      output.restore();
    }
  });

  test("finds a marker in an audit row, a console call and a thrown error", async () => {
    const t = newTest();
    const { orgA } = await seed(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("auditLog", {
        orgId: orgA.orgId,
        actorId: orgA.admin.memberId,
        action: "residents.updateFaceSheet",
        table: "residents",
        docId: "r1",
        after: { changed: ["allergies"], allergies: marker("allergies") },
      });
    });
    const output = captureConsole();
    const error = await captureError(
      Promise.reject(new ConvexError({ code: "CONFLICT", message: `Already lives at ${marker("home")}` })),
    );
    try {
      console.error("resident", { phone: marker("phone") });
      const leaks = await sentinelLeaks(t, { console: output, errors: [error] });
      expect(leaks).toEqual([
        expect.stringMatching(/^auditLog\[\d+\]\.after\.allergies$/),
        expect.stringMatching(/^console\.error#0\[1\]\.phone$/),
        "errors[0].message",
        "errors[0].data.message",
      ]);
    } finally {
      output.restore();
    }
  });

  test("captureError returns null when the promise resolves", async () => {
    expect(await captureError(Promise.resolve(1))).toBeNull();
  });
});
