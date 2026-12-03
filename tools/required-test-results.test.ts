import { describe, expect, it } from "vitest";
import { REQUIRED_PDF_SUITES, verifyRequiredTestResults } from "./required-test-results";

const passing = () => ({ testResults: REQUIRED_PDF_SUITES.map(path => ({ name: `/checkout/${path}`, status: "passed", assertionResults: [{ status: "passed" }] })) });
describe("required CI coverage", () => {
  it("requires all four PDF suites to execute", () => {
    expect(verifyRequiredTestResults(passing())).toEqual([]);
    expect(verifyRequiredTestResults({ testResults: passing().testResults.slice(1) })).toHaveLength(1);
  });
  it("fails for skipped tests, failed suites, or empty suites", () => {
    for (const status of ["pending", "skipped", "todo", "failed"]) {
      const report = passing();
      const suite = report.testResults[0];
      if (!suite) throw new Error("Fixture missing");
      suite.assertionResults = [{ status }];
      expect(verifyRequiredTestResults(report)).toHaveLength(1);
    }
    const empty = passing();
    const suite = empty.testResults[0];
    if (!suite) throw new Error("Fixture missing");
    suite.assertionResults = [];
    expect(verifyRequiredTestResults(empty)).toHaveLength(1);
    suite.status = "failed";
    expect(verifyRequiredTestResults(empty)).toHaveLength(1);
  });
});