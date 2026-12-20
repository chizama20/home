import { describe, expect, it } from "vitest";

import { mismatchesMaskedEmail } from "./invite-email-hint";

const MASK = "n••@example.com";

describe("mismatchesMaskedEmail", () => {
  it("accepts an email the mask could stand for", () => {
    expect(mismatchesMaskedEmail("nina@example.com", MASK)).toBe(false);
    expect(mismatchesMaskedEmail("  Nina@Example.COM ", MASK)).toBe(false);
  });

  it("flags a different first character or domain", () => {
    expect(mismatchesMaskedEmail("mina@example.com", MASK)).toBe(true);
    expect(mismatchesMaskedEmail("nina@example.org", MASK)).toBe(true);
    expect(mismatchesMaskedEmail("nina@mail.example.com", MASK)).toBe(true);
  });

  it("stays quiet until the email is complete", () => {
    expect(mismatchesMaskedEmail("", MASK)).toBe(false);
    expect(mismatchesMaskedEmail("mina@exa", MASK)).toBe(false);
  });

  it("ignores a mask without a domain", () => {
    expect(mismatchesMaskedEmail("nina@example.com", "••")).toBe(false);
  });
});
