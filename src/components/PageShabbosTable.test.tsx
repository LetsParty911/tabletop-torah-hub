// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const issue = (n: number) => ({ id: id(n), title: `Sheet ${n}`, page_count: n, publication_id: null, publisher: null, parsha_key: "Vayechi", jewish_year: 5787 });

vi.mock("@tanstack/react-router", () => ({ Link: (p: { children: unknown }) => <a>{p.children as never}</a> }));
vi.mock("@/integrations/supabase/api.functions", () => ({
  getParshaOverride: vi.fn(async () => ({ override: null, isActive: false })),
  listHomepageWeek: vi.fn(async () => ({ resources: [issue(1), issue(2)], isFallback: false, fallbackParshaKey: null })),
}));
vi.mock("@/lib/hebcal", () => ({ resolveHebcalParsha: vi.fn(async () => ({ parshaKey: "Vayechi", label: "Parshas Vayechi", readingDate: "2026-12-26" })) }));
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: vi.fn() }));

import { PageShabbosTable } from "./PageShabbosTable";

const saved = () => JSON.parse(localStorage.getItem("tftt.shabbos-table.v1") || "null");

describe("My Shabbos Table on publication and reader pages", () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it("adds to the table saved on the homepage without losing what is there", async () => {
    localStorage.setItem("tftt.shabbos-table.v1", JSON.stringify({ week: "vayechi-5787", ids: [id(2)] }));
    render(<PageShabbosTable pdfId={id(1)} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add to My Shabbos Table: Sheet 1" }));
    expect(saved()).toEqual({ week: "vayechi-5787", ids: [id(2), id(1)] });
    expect(screen.getByRole("button", { name: /Review my table/ }).textContent).toContain("2 selected · 3 pages");
  });

  it("offers nothing for an issue outside this week's collection", async () => {
    const { container } = render(<PageShabbosTable pdfId={id(9)} />);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(container.innerHTML).toBe("");
    expect(saved()).toBeNull();
  });
});
