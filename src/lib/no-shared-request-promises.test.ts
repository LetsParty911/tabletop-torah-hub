import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// On the hosting runtime a promise can settle only in the request that created
// it. A promise kept at module scope and awaited by a later request fails that
// request (the December 18 and December 23 homepage errors). Only finished
// values may be kept between requests.
const HOLDER = [
  /^(?:export\s+)?(?:let|const|var)\s+\w+\s*:\s*[^=\n]*Promise</,
  /^(?:export\s+)?(?:let|const|var)\s+\w+\s*=\s*new\s+(?:Map|Set|WeakMap)<[^=\n]*Promise</,
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "components" || name === "assets" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".gen.ts") ? [path] : [];
  });
}

describe("no in-progress work is shared between requests", () => {
  it("keeps no promise at module scope in server-reachable code", () => {
    const offenders = sourceFiles("src").flatMap((file) =>
      readFileSync(file, "utf8").split("\n").flatMap((line, index) =>
        HOLDER.some((pattern) => pattern.test(line)) ? [`${file}:${index + 1}: ${line.trim().slice(0, 100)}`] : []));
    expect(offenders).toEqual([]);
  });

  it("recognises the pattern it guards against", () => {
    for (const line of [
      "let publishedRowsPending: Promise<any[]> | null = null;",
      "const inFlight = new Map<string, Promise<HebcalShabbat>>();",
      "const pending=new Map<string,Promise<IpapiCheck>>();",
      "let inProgress:Promise<void>|null=null;",
    ]) expect(HOLDER.some((pattern) => pattern.test(line))).toBe(true);
    expect(HOLDER.some((pattern) => pattern.test("let cached: { value: Inventory; expiresAt: number } | null = null;"))).toBe(false);
  });
});
