import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";

import { getErrorField, getErrorMessage } from "./errors";

const appError = (data: Record<string, string>) => new ConvexError(data);

describe("getErrorField", () => {
  test("VALIDATION and CONFLICT carry their field", () => {
    expect(getErrorField(appError({ code: "VALIDATION", message: "Bad", field: "email" }))).toBe("email");
    expect(getErrorField(appError({ code: "CONFLICT", message: "Taken", field: "slug" }))).toBe("slug");
  });

  test("NOT_FOUND carries its field, but its message stays generic", () => {
    const err = appError({ code: "NOT_FOUND", message: "Not found", field: "primaryHomeId" });
    expect(getErrorField(err)).toBe("primaryHomeId");
    expect(getErrorMessage(err)).toBe("We couldn't find that. It may have been removed.");
  });

  test("other codes, unknown fields and non-app errors have no field", () => {
    expect(getErrorField(appError({ code: "FORBIDDEN", message: "No", field: "email" }))).toBeNull();
    expect(getErrorField(appError({ code: "VALIDATION", message: "Bad", field: "password" }))).toBeNull();
    expect(getErrorField(appError({ code: "NOT_FOUND", message: "Not found" }))).toBeNull();
    expect(getErrorField(new Error("boom"))).toBeNull();
  });
});
