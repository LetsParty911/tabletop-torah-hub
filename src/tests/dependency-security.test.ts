// Guard for the seroval advisories (GHSA-p6vx-979v-rg4c and the later decoder
// advisories up to GHSA-973r-whhp-p5hg). TanStack Start runs seroval's
// `fromJSON` on server-function request payloads, so a vulnerable version must
// not return through a lockfile refresh or an override change.
//
// The installed copy reflects bun.lockb (the lockfile CI and the build use);
// package-lock.json is checked separately because it is also committed.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const readJson = (path: string) => JSON.parse(readFileSync(resolve(process.cwd(), path), "utf8"));

/** True when `version` is `floor` or a later release. */
function atLeast(version: string, floor: string): boolean {
  const a = version.split(".").map(Number);
  const b = floor.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return true;
}

/**
 * seroval 1.8.x is safe from 1.8.10. On the 1.9 line the fixes landed later
 * (1.9.6), so 1.9.0 to 1.9.5 must not pass just because they sort higher.
 */
function isPatchedSeroval(version: string): boolean {
  if (version.startsWith("1.8.")) return atLeast(version, "1.8.10");
  return atLeast(version, "1.9.6");
}

const floors = {
  seroval: isPatchedSeroval,
  "seroval-plugins": (version: string) => atLeast(version, "1.8.1"),
};

describe("serialization dependencies stay patched", () => {
  it("installs patched seroval packages", () => {
    for (const [name, ok] of Object.entries(floors)) {
      const { version } = readJson(`node_modules/${name}/package.json`);
      expect(ok(version), `${name}@${version} is below the patched release`).toBe(true);
    }
  });

  it("locks only patched copies in package-lock.json", () => {
    const { packages } = readJson("package-lock.json") as {
      packages: Record<string, { version: string }>;
    };
    for (const [name, ok] of Object.entries(floors)) {
      const copies = Object.entries(packages).filter(([path]) =>
        path.endsWith(`node_modules/${name}`),
      );
      expect(copies.length).toBeGreaterThan(0);
      for (const [path, { version }] of copies) {
        expect(ok(version), `${path}@${version} is below the patched release`).toBe(true);
      }
    }
  });

  it("rejects the versions that were locked before this fix", () => {
    for (const version of ["1.6.0", "1.6.9", "1.6.12", "1.8.9", "1.9.5"]) {
      expect(isPatchedSeroval(version)).toBe(false);
    }
    for (const version of ["1.8.10", "1.9.6", "1.9.7"]) {
      expect(isPatchedSeroval(version)).toBe(true);
    }
  });
});
