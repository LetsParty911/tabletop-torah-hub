import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import BotsByPatternCard from "./BotsByPatternCard";
import {
  BOT_PATTERN_EXPLANATIONS,
  BOT_PATTERN_LABELS,
  BOT_PATTERNS,
  emptyBotPatternCounts,
} from "@/lib/bot-patterns";

describe("P36 Bots by pattern card", () => {
  it("shows one row per New York day with a total per pattern", () => {
    const day29 = {
      ...emptyBotPatternCounts(),
      cloudflare_chrome152_group: 485,
      home_pdf_landing: 117,
    };
    const day30 = {
      ...emptyBotPatternCounts(),
      cloudflare_chrome152_group: 384,
      quick_click_no_signal: 1,
    };
    const html = renderToStaticMarkup(
      <BotsByPatternCard
        data={{
          order: BOT_PATTERNS,
          labels: BOT_PATTERN_LABELS,
          explanations: BOT_PATTERN_EXPLANATIONS,
          totals: {
            ...emptyBotPatternCounts(),
            cloudflare_chrome152_group: 869,
            home_pdf_landing: 117,
            quick_click_no_signal: 1,
          },
          byDay: [
            { day: "2026-12-30", total: 385, counts: day30 },
            { day: "2026-12-29", total: 602, counts: day29 },
          ],
        }}
      />,
    );
    expect(html).toContain("Bots by pattern");
    expect(html).toContain("987 sessions were set aside");
    expect(html.match(/<tr/g)).toHaveLength(4); // header, two days, all-days footer
    expect(html.indexOf("Wed, Dec 30")).toBeLessThan(html.indexOf("Tue, Dec 29"));
    expect(html).toContain(BOT_PATTERN_LABELS.cloudflare_chrome152_group);
  });

  it("says so when nothing was set aside, and hides without data", () => {
    expect(
      renderToStaticMarkup(
        <BotsByPatternCard data={{ totals: emptyBotPatternCounts(), byDay: [] }} />,
      ),
    ).toContain("No set-aside sessions in this period.");
    expect(renderToStaticMarkup(<BotsByPatternCard data={null} />)).toBe("");
  });
});
