/** Fail CI when an explicitly required suite was absent, empty or skipped. */
export const REQUIRED_PDF_SUITES = [
  "src/lib/pdf-access.test.ts",
  "src/lib/pdf-reporting.test.ts",
  "src/lib/legacy-public-redirects.test.ts",
  "src/integrations/supabase/counted-pdf-opens-report.test.ts",
] as const;

type Assertion = { status?: string };
type Suite = { name?: string; status?: string; assertionResults?: Assertion[] };
export function verifyRequiredTestResults(report: { testResults?: Suite[] }, required: readonly string[] = REQUIRED_PDF_SUITES): string[] {
  return required.flatMap(path => {
    const suite = report.testResults?.find(s => s.name?.replaceAll("\\", "/").endsWith("/" + path));
    if (!suite) return [`Required suite did not execute: ${path}`];
    if (suite.status !== "passed") return [`Required suite did not pass: ${path}`];
    if (!suite.assertionResults?.length) return [`Required suite contains no tests: ${path}`];
    if (suite.assertionResults.some(test => test.status !== "passed")) return [`Required suite has failed or skipped tests: ${path}`];
    return [];
  });
}