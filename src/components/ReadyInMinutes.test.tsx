import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("@tanstack/react-router", () => ({ Link: (p: { children: unknown; "aria-label"?: string }) => <a href="#" aria-label={p["aria-label"]}>{p.children as never}</a> }));
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: vi.fn(), trackCtaClick: vi.fn() }));
vi.mock("@/integrations/supabase/api.functions", () => ({}));

import { ReadyInMinutes } from "./ReadyInMinutes";
import { ParshaIntroCard } from "./ParshaIntroCard";
import { parshaIntroFor } from "@/lib/parsha-intros";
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
      expect.stringContaining("Parsha Q&A"),
      expect.stringContaining("Stories for the Table"),
      expect.stringContaining("Ramban Pearls"),
    ]);
    expect(within(list).getByRole("link", { name: "Discuss: Parsha Q&A — Parsha Questions & Answers, 2 pages" })).toBeTruthy();
    expect(within(list).getByRole("link", { name: "Learn: Ramban Pearls — Parsha Pearls from the Ramban, 1 page" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Print this week's selection \(6 pages\)/ })).toBeTruthy();
    expect(screen.getByText("One PDF, ready to print. Free, no account.")).toBeTruthy();
  });
});


describe("P28 mobile parsha intro disclosure", () => {
  it("opens and closes the full approved content without changing the parsha page", () => {
    const intro = parshaIntroFor("Shemos", 5787)!;
    const { rerender } = render(<ParshaIntroCard intro={intro} label="Parshas Shemos" compactOnPhone />);
    const toggle = screen.getByRole("button", { name: "Read more" });
    const content = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(content.classList.contains("hidden")).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(content.classList.contains("hidden")).toBe(false);
    expect(content.querySelector("details")?.open).toBe(true);
    expect(content.textContent).toContain(intro.question);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    rerender(<ParshaIntroCard intro={intro} label="Parshas Shemos" />);
    expect(screen.queryByRole("button", { name: "Read more" })).toBeNull();
  });
});

describe("P34 sharper pick images", () => {
  const base =
    "https://project.supabase.co/storage/v1/object/public/pdf-thumbs/a7a14e40-3509-4e68-8764-c395a5e53e59";
  const v = "c".repeat(32);
  it("offers 160, 360 and the original page image on wide screens", () => {
    const withImages = R.map((r, i) =>
      i === 0
        ? {
            ...r,
            small_thumb_url: `${base}.${v}.small.webp`,
            medium_thumb_url: `${base}.${v}.medium.webp`,
            thumb_url: `${base}.png?v=${v}`,
          }
        : r,
    );
    const { container } = render(
      <ReadyInMinutes
        picks={pickWeeklySelection(withImages, "Shemos", 5787)!}
        edition="Parshas Shemos"
        titleOf={(r) => r.title}
      />,
    );
    const image = container.querySelector("img")!;
    expect(image.getAttribute("src")).toBe(`${base}.${v}.small.webp`);
    expect(image.getAttribute("srcset")).toBe(
      `${base}.${v}.small.webp 160w, ${base}.${v}.medium.webp 360w, ${base}.png?v=${v} 618w`,
    );
    expect(image.getAttribute("sizes")).toBe("(min-width: 640px) 280px, 24px");
  });
  it("keeps the single small image when no 360 px copy is confirmed", () => {
    const withSmall = R.map((r, i) =>
      i === 0 ? { ...r, small_thumb_url: `${base}.${v}.small.webp` } : r,
    );
    const { container } = render(
      <ReadyInMinutes
        picks={pickWeeklySelection(withSmall, "Shemos", 5787)!}
        edition="Parshas Shemos"
        titleOf={(r) => r.title}
      />,
    );
    const image = container.querySelector("img")!;
    expect(image.getAttribute("srcset")).toBeNull();
    expect(image.getAttribute("sizes")).toBeNull();
  });
});
