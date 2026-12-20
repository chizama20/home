import { describe, expect, test } from "vitest";
import {
  AUTH_CODE_LENGTH,
  deploymentNameFromCloudUrl,
  devEmailLoggingEnabled,
  generateAuthCode,
} from "./email";
import { isValidEmail, normalizeEmail } from "./emailAddress";

describe("generateAuthCode", () => {
  test("returns 8 digits", () => {
    for (let i = 0; i < 200; i++) {
      expect(generateAuthCode()).toMatch(new RegExp(`^\\d{${AUTH_CODE_LENGTH}}$`));
    }
  });
});

describe("email addresses", () => {
  test("normalize trims and lowercases; non-strings become empty", () => {
    expect(normalizeEmail("  Ann@Example.COM ")).toBe("ann@example.com");
    expect(normalizeEmail(undefined)).toBe("");
    expect(normalizeEmail(42)).toBe("");
  });

  test("validation accepts a plain address and rejects junk", () => {
    expect(isValidEmail("ann@example.com")).toBe(true);
    for (const bad of ["", "ann", "ann@", "@example.com", "ann@example", "a b@example.com", "a@b@c.com"]) {
      expect(isValidEmail(bad)).toBe(false);
    }
    expect(isValidEmail(`${"a".repeat(250)}@x.co`)).toBe(false);
  });
});

describe("dev auth code logging gate", () => {
  const cloudUrl = "https://unique-bandicoot-232.convex.cloud";

  test("parses deployment names, failing closed on anything else", () => {
    expect(deploymentNameFromCloudUrl(cloudUrl)).toBe("unique-bandicoot-232");
    expect(deploymentNameFromCloudUrl("https://happy-cat-1.eu-west-1.convex.cloud")).toBe("happy-cat-1");
    expect(deploymentNameFromCloudUrl("http://127.0.0.1:3210")).toBeNull();
    expect(deploymentNameFromCloudUrl("https://api.example.com")).toBeNull();
    expect(deploymentNameFromCloudUrl(undefined)).toBeNull();
  });

  test("on only when the flag names this deployment and test mode is on", () => {
    expect(devEmailLoggingEnabled({ flag: "unique-bandicoot-232", cloudUrl, testMode: true })).toBe(true);
  });

  test("off when the flag is unset or empty", () => {
    expect(devEmailLoggingEnabled({ flag: undefined, cloudUrl, testMode: true })).toBe(false);
    expect(devEmailLoggingEnabled({ flag: "", cloudUrl, testMode: true })).toBe(false);
  });

  test("off when the flag names another deployment (e.g. copied to production)", () => {
    expect(devEmailLoggingEnabled({ flag: "unique-bandicoot-232", cloudUrl: "https://prod-name-9.convex.cloud", testMode: true })).toBe(false);
    expect(devEmailLoggingEnabled({ flag: "true", cloudUrl, testMode: true })).toBe(false);
  });

  test("off when Resend test mode is off, or the deployment can't be identified", () => {
    expect(devEmailLoggingEnabled({ flag: "unique-bandicoot-232", cloudUrl, testMode: false })).toBe(false);
    expect(devEmailLoggingEnabled({ flag: "unique-bandicoot-232", cloudUrl: undefined, testMode: true })).toBe(false);
  });
});
