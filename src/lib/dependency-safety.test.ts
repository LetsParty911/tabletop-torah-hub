import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Every installed copy of a package, including nested ones. */
function installedVersions(name: string, modules = join(process.cwd(), "node_modules")): string[] {
  if (!existsSync(modules)) return [];
  const found: string[] = [];
  for (const entry of readdirSync(modules, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const packages = entry.name.startsWith("@")
      ? readdirSync(join(modules, entry.name)).map((child) => join(entry.name, child))
      : [entry.name];
    for (const pkg of packages) {
      const dir = join(modules, pkg);
      if (pkg === name) {
        found.push(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version);
      }
      found.push(...installedVersions(name, join(dir, "node_modules")));
    }
  }
  return found;
}

function atLeast(version: string, minimum: string): boolean {
  return version.localeCompare(minimum, undefined, { numeric: true }) >= 0;
}

/** seroval decodes server-function input before any app code runs. */
function isPatchedSeroval(version: string): boolean {
  if (version.startsWith("1.8.")) return atLeast(version, "1.8.10");
  return atLeast(version, "1.9.6");
}

describe("patched versions of libraries that read untrusted input", () => {
  it("tells fixed seroval releases from vulnerable ones", () => {
    for (const version of ["1.6.0", "1.6.9", "1.6.12", "1.8.9", "1.9.5"]) {
      expect(isPatchedSeroval(version), version).toBe(false);
    }
    for (const version of ["1.8.10", "1.9.6", "1.9.9"]) {
      expect(isPatchedSeroval(version), version).toBe(true);
    }
  });

  it("installs only patched copies of seroval", () => {
    const versions = installedVersions("seroval");
    expect(versions.length).toBeGreaterThan(0);
    expect(versions.filter((version) => !isPatchedSeroval(version))).toEqual([]);
  });
});
