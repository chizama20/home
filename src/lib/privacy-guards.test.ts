// @vitest-environment node
// Repo guards for the PHI channels (docs/step-10-phase0-domain-model.md §10).
// Some pass trivially until resident screens exist; they are here so the
// first resident screen can't ship without them.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, test } from "vitest";
import { SETTINGS_TABLE } from "../../convex/lib/settingsCore";

const ROOT = join(__dirname, "..", "..");
const SRC = join(ROOT, "src");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(name)) out.push(path);
  }
  return out;
}

const FILES = walk(SRC);
const rel = (path: string) => relative(ROOT, path).split(sep).join("/");

test("the scan sees the app", () => {
  expect(FILES.length).toBeGreaterThan(50);
  expect(FILES.map(rel)).toContain("src/app/[orgSlug]/residents/page.tsx");
});

describe("resident files leave Convex only through POST /resident-files", () => {
  const CONVEX = join(ROOT, "convex");
  const convexFiles = walk(CONVEX).filter((file) => !file.includes(`${sep}_generated${sep}`) && !/\.test\.ts$/.test(file));

  test("no storage URLs: nothing in convex/ calls getUrl", () => {
    expect(convexFiles.filter((file) => /\bgetUrl\s*\(/.test(readFileSync(file, "utf8"))).map(rel)).toEqual([]);
  });

  test("only resident documents put files into storage", () => {
    const writers = convexFiles
      .filter((file) => /\bstorage\.(generateUploadUrl|store)\s*\(/.test(readFileSync(file, "utf8")))
      .map(rel);
    expect(writers).toEqual(["convex/residentDocuments.ts"]);
  });

  // A storage id appears only in the schema, the create argument and the
  // file route's internal authorize; no public return validator holds one.
  test("storage ids live only where the allow-list says", () => {
    const allowed = ["convex/schema.ts", "convex/residentDocuments.ts", "convex/residentFiles.ts"];
    const found = convexFiles.filter((file) => readFileSync(file, "utf8").includes('v.id("_storage")')).map(rel);
    expect(found.sort()).toEqual(allowed.sort());
    const create = readFileSync(join(CONVEX, "residentDocuments.ts"), "utf8");
    expect(create.match(/v\.id\("_storage"\)/g)).toHaveLength(1);
    expect(create).toMatch(/storageId: v\.id\("_storage"\),\n\s+type: documentTypeValidator/);
  });

  // Settings rows (sub-step F) change only through lib/settings.ts commit,
  // which writes the revision and the audit row (values never free text);
  // revisions are append-only.
  test("settings tables are written only by lib/settings.ts; revisions are never patched or deleted", () => {
    // Every feature's row table (from the layer's own map), the revisions,
    // and lib/settings.ts's generic write through `table`.
    const tables = [...Object.values(SETTINGS_TABLE), "settingsRevisions"].map((name) => `"${name}"`);
    const writes = new RegExp(`\\bdb\\.(insert|patch|replace|delete)\\(\\s*(${[...tables, "table\\b"].join("|")})`);
    const writers = convexFiles.filter((file) => writes.test(readFileSync(file, "utf8"))).map(rel);
    expect(writers).toEqual(["convex/lib/settings.ts"]);
    const settings = readFileSync(join(CONVEX, "lib", "settings.ts"), "utf8");
    expect(settings.match(/db\.\w+\(\s*"settingsRevisions"/g)).toEqual(['db.insert("settingsRevisions"']);
  });
});

describe("Vercel / the Next server never touches resident data", () => {
  // Built from parts so this file doesn't match itself.
  const directive = new RegExp(`["']use ${"server"}["']`);

  test("no server actions: no use-server directive anywhere in src/", () => {
    expect(FILES.filter((file) => directive.test(readFileSync(file, "utf8"))).map(rel)).toEqual([]);
  });

  test("no Pages Router (its API routes run on the server)", () => {
    expect(() => statSync(join(SRC, "pages"))).toThrow();
  });

  test("no route handlers in src/app (allow-list empty)", () => {
    const allowed: string[] = [];
    const routes = FILES.map(rel).filter((file) => /^src\/app\/.*\broute\.(ts|tsx|js|jsx|mjs)$/.test(file));
    expect(routes.filter((file) => !allowed.includes(file))).toEqual([]);
  });

  // Loading the full ESLint config (Next + TypeScript plugins) takes
  // seconds, far longer under the parallel suite: done once here, under a
  // hook timeout of its own, so the test below only lints.
  const eslint = new ESLint({ cwd: ROOT });
  beforeAll(async () => {
    await eslint.calculateConfigForFile(join(ROOT, "src", "app", "x.ts"));
  }, 120_000);

  test("ESLint refuses convex/nextjs and convex/browser in src/, nowhere else", async () => {
    const restricted = async (code: string, filePath: string) => {
      const [result] = await eslint.lintText(code, { filePath: join(ROOT, filePath) });
      return result.messages.filter((m) => m.ruleId === "no-restricted-imports").length;
    };
    expect(await restricted('import { fetchQuery } from "convex/nextjs";\nvoid fetchQuery;\n', "src/app/x.ts")).toBe(1);
    expect(
      await restricted('import { ConvexHttpClient } from "convex/browser";\nvoid ConvexHttpClient;\n', "src/features/x/y.tsx"),
    ).toBe(1);
    expect(
      await restricted(
        'import { convexAuthNextjsToken } from "@convex-dev/auth/nextjs/server";\nvoid convexAuthNextjsToken;\n',
        "src/app/x.tsx",
      ),
    ).toBe(1);
    expect(await restricted('import { fetchQuery } from "convex/nextjs";\nvoid fetchQuery;\n', "src/app/x.mjs")).toBe(1);
    expect(
      await restricted(
        'import { convexAuthNextjsMiddleware } from "@convex-dev/auth/nextjs/server";\nvoid convexAuthNextjsMiddleware;\n',
        "src/proxy.ts",
      ),
    ).toBe(0);
    expect(await restricted('import { useQuery } from "convex/react";\nvoid useQuery;\n', "src/app/x.ts")).toBe(0);
  }, 120_000);
});

describe("no resident or document id in any URL", () => {
  const residentFiles = FILES.filter((file) => /[\\/](residents)([\\/]|$)/.test(file));

  test("no dynamic route segment under residents", () => {
    const dynamic = FILES.map(rel).filter((file) => /\/residents\/(.*\/)?\[/.test(file));
    expect(dynamic).toEqual([]);
  });

  test("resident screens use only allow-listed search params (view=resident)", () => {
    const allowed = new Set(["view"]);
    const keys = new Set<string>();
    for (const file of residentFiles) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/["'`][^"'`]*[?&]([A-Za-z_][\w-]*)=/g)) keys.add(match[1]);
      for (const match of source.matchAll(/(?:searchParams|params)\.(?:set|append)\(\s*["'`]([\w-]+)["'`]/g)) keys.add(match[1]);
    }
    expect([...keys].filter((key) => !allowed.has(key))).toEqual([]);
  });

  test("a param set through a constant resolves to an allow-listed key", () => {
    const allowed = new Set(["view"]);
    const sources = residentFiles.map((file) => readFileSync(file, "utf8"));
    // Every `export const NAME = "value"` / `const NAME = "value"` in resident files.
    const constants = new Map<string, string>();
    for (const source of sources) {
      for (const match of source.matchAll(/\bconst\s+([A-Z][A-Z0-9_]*)\s*=\s*["'`]([^"'`]*)["'`]/g)) {
        constants.set(match[1], match[2]);
      }
    }
    const keys: string[] = [];
    for (const source of sources) {
      for (const match of source.matchAll(/\.(?:set|append)\(\s*([A-Z][A-Z0-9_]*)\b/g)) {
        // An unresolvable constant fails: it can't be checked.
        keys.push(constants.get(match[1]) ?? `<unresolved ${match[1]}>`);
      }
    }
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.filter((key) => !allowed.has(key))).toEqual([]);
  });

  test("nothing builds a URL, link or redirect from a resident or document id", () => {
    const urlish = /href|router\.(push|replace|prefetch)|searchParams|URLSearchParams|location\.|redirect\(|redirectTo|pathname/;
    const offenders: string[] = [];
    for (const file of FILES) {
      if (file === __filename) continue;
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (/\b(residentId|documentId)\b/.test(line) && urlish.test(line)) offenders.push(`${rel(file)}:${i + 1}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});

describe("an opened document never outlives the viewer", () => {
  // Test files fake these APIs; only shipped code counts.
  const shipped = FILES.filter((file) => file !== __filename && !/\.test\.tsx?$/.test(file));
  const using = (pattern: RegExp) => shipped.filter((file) => pattern.test(readFileSync(file, "utf8"))).map(rel).sort();

  test("no browser storage that could keep a file: no Cache API, service worker, IndexedDB or sessionStorage", () => {
    expect(using(/\bcaches\.|\bserviceWorker\b|\bindexedDB\b|\bsessionStorage\b/)).toEqual([]);
  });

  test("Blob URLs are made only by the document viewer's session, the document download and the timesheet CSV", () => {
    expect(using(/createObjectURL\s*\(/)).toEqual(
      [
        "src/features/residents/api/use-resident-file.ts",
        "src/features/residents/lib/documents.ts",
        "src/features/timesheets/lib/download.ts",
      ].sort(),
    );
  });

  test("only the document viewer renders a frame", () => {
    expect(using(/<iframe\b/)).toEqual(["src/features/residents/components/document-viewer.tsx"]);
  });

  test("a resident document is saved only under the type-and-date name", () => {
    const names: string[] = [];
    for (const file of shipped.filter((f) => /[\\/]residents[\\/]/.test(f))) {
      for (const match of readFileSync(file, "utf8").matchAll(/\.download\s*=\s*([^;\n]+)/g)) names.push(match[1].trim());
    }
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((name) => !name.startsWith("documentFilename("))).toEqual([]);
  });
});

// The scanner below reads JSX tags with attributes that contain arrow
// functions (`=>`), so it tracks braces instead of stopping at the first ">".
function jsxTags(source: string, names: readonly string[]): string[] {
  const tags: string[] = [];
  const opener = new RegExp(`<(${names.join("|")})(?=[\\s/>])`, "g");
  for (const match of source.matchAll(opener)) {
    let depth = 0;
    let end = match.index + match[0].length;
    for (; end < source.length; end++) {
      const ch = source[end];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      else if (ch === ">" && depth === 0) break;
    }
    tags.push(source.slice(match.index, end + 1));
  }
  return tags;
}

describe("resident forms and page titles", () => {
  const residentFiles = FILES.filter((file) => /[\\/]residents[\\/]/.test(file) && file.endsWith(".tsx"));

  test("every resident form and text control has autoComplete=\"off\"", () => {
    const offenders: string[] = [];
    let seen = 0;
    for (const file of residentFiles) {
      for (const tag of jsxTags(readFileSync(file, "utf8"), ["form", "Input", "Textarea", "NativeSelect", "input"])) {
        // Checkboxes and file pickers don't autofill.
        seen++;
        if (/type="(checkbox|file)"/.test(tag)) continue;
        if (!tag.includes('autoComplete="off"')) offenders.push(`${rel(file)}: ${tag.slice(0, 60)}`);
      }
    }
    expect(residentFiles.length).toBeGreaterThan(5);
    // The scan must actually find the forms, or it proves nothing.
    expect(seen).toBeGreaterThan(20);
    expect(offenders).toEqual([]);
  });

  test("nothing changes document.title (a resident name would reach history and print headers)", () => {
    const writes = FILES.filter((file) => file !== __filename)
      .filter((file) => /document\.title\s*=(?!=)/.test(readFileSync(file, "utf8")))
      .map(rel);
    expect(writes).toEqual([]);
  });
});
