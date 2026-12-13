import { describe, expect, it } from "vitest";
import { csvCell } from "./open-pdf-clicks";

describe("csvCell formula neutralization", () => {
  it("prefixes formula-leading text so spreadsheets treat it as text", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+1")).toBe(`"'+1"`);
    expect(csvCell("@SUM")).toBe(`"'@SUM"`);
  });
  it("leaves ordinary values and numbers unchanged", () => {
    expect(csvCell("Vayeishev")).toBe("Vayeishev");
    expect(csvCell(-3)).toBe("-3");
  });
});
