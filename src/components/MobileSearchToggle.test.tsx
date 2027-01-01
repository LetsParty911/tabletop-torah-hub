import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { MobileSearchToggle } from "./MobileSearchToggle";

describe("P40 phone header search", () => {
  it("is a phone-only button that opens the shared search panel", () => {
    const html = renderToStaticMarkup(<MobileSearchToggle open={false} onToggle={() => {}} />);
    expect(html).toContain('aria-label="Search Torah For The Table"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="site-search-panel"');
    expect(html).toContain("lg:hidden");
  });
  it("says Close when the panel is open", () => {
    const html = renderToStaticMarkup(<MobileSearchToggle open onToggle={() => {}} />);
    expect(html).toContain('aria-label="Close site search"');
    expect(html).toContain('aria-expanded="true"');
  });
  it("the header renders the search panel on every screen size, not desktop only", () => {
    const src = readFileSync("src/routes/__root.tsx", "utf8");
    expect(src).toContain("<MobileSearchToggle");
    expect(src).toMatch(/id="site-search-panel" className="border-t border-accent\/15 pt-3"/);
    expect(src).not.toMatch(/hidden border-t border-accent\/15 pt-3 lg:block"><SearchForm/);
  });
});
