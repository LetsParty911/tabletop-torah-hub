import { readFileSync } from "node:fs";
import { verifyRequiredTestResults } from "./required-test-results";

// Extra arguments name the required suites; without them it is the PDF list.
const [path, ...named] = process.argv.slice(2);
if (!path) throw new Error("A Vitest JSON results file is required");
const report = JSON.parse(readFileSync(path, "utf8"));
const errors = named.length ? verifyRequiredTestResults(report, named) : verifyRequiredTestResults(report);
if (errors.length) throw new Error(errors.join("\n"));
console.log(`All ${named.length || "four required PDF"} suites executed, with no missing or skipped tests.`);