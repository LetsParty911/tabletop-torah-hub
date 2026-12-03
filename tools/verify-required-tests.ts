import { readFileSync } from "node:fs";
import { verifyRequiredTestResults } from "./required-test-results";

const path = process.argv[2];
if (!path) throw new Error("A Vitest JSON results file is required");
const errors = verifyRequiredTestResults(JSON.parse(readFileSync(path, "utf8")));
if (errors.length) throw new Error(errors.join("\n"));
console.log("All four required PDF suites executed, with no missing or skipped tests.");