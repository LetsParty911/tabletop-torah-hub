import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

vi.mock("@tanstack/react-router", () => ({ Link: (p: { children: unknown }) => <a href="#">{p.children as never}</a> }));
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: vi.fn() }));
vi.mock("@/integrations/supabase/api.functions", () => ({}));

import { ReadyInMinutes } from "./ReadyInMinutes";
import { pickWeeklySelection } from "@/lib/weekly-selection";

afterEach(cleanup);

const R = [
  { id: "a7a14e40-3509-4e68-8764-c395a5e53e59", title: "Parsha Questions & Answers", format_type: "Questions & Answers", page_count: 2 },
  { id: "15aa0fd6-da87-4346-8057-df9a95516c88", title: "Stories for the Shabbos Table", format_type: "Stories", page_count: 3 },
  { id: "197161b8-d59c-4313-aadf-aa4cb840687b", title: "Parsha Pearls from the Ramban", format_type: "Meforshim & Medrash", page_count: 1 },
];

describe("Ready in Minutes", () => {
  it("shows the three roles and one print button for all of them", () => {
    render(<ReadyInMinutes picks={pickWeeklySelection(R, "Shemos", 5787)!} edition="Parshas Shemos" titleOf={r => r.title} />);
    const list = screen.getByRole("list", { name: "This week's selection" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map(li => li.textContent)).toEqual([
      expect.stringContaining("DiscussParsha Questions & Answers"),
      expect.stringContaining("InspireStories for the Shabbos Table"),
      expect.stringContaining("LearnParsha Pearls from the Ramban"),
    ]);
    expect(screen.getByRole("button", { name: /Print this week's selection \(6 pages\)/ })).toBeTruthy();
    expect(screen.getByText("One PDF, ready to print. Free, no account.")).toBeTruthy();
  });
});
