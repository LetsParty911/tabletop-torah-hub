import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
const track = vi.hoisted(() => vi.fn());
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: (...args: unknown[]) => track(...args) }));
import { TableReview, type Table } from "./ShabbosTable";

afterEach(() => {
  cleanup();
  track.mockReset();
});
const items = [{ id: "a" }, { id: "b" }];
const renderBar = (openToPrint: () => void) =>
  render(
    <TableReview
      table={
        {
          items,
          reviewDismissed: false,
          setOpen: () => {},
          dismissReview: () => {},
          openToPrint,
        } as unknown as Table
      }
    />,
  );

describe("My Shabbos Table Print button is counted as a press of TFTT's own Print button", () => {
  it("sends one print_click with placement and count only (no new personal data), then opens the print copy", () => {
    const openToPrint = vi.fn();
    renderBar(openToPrint);
    fireEvent.click(
      screen.getByRole("button", { name: "Print my table: 2 selections as one PDF" }),
    );
    expect(track).toHaveBeenCalledTimes(1);
    expect(track.mock.calls[0]).toEqual([
      "print_click",
      { metadata: { feature: "shabbos_table", placement: "my_table_review_bar", count: 2 } },
    ]);
    expect(openToPrint).toHaveBeenCalledOnce();
  });

  it("still opens the print copy when tracking throws", () => {
    track.mockImplementation(() => {
      throw new Error("analytics down");
    });
    const openToPrint = vi.fn();
    renderBar(openToPrint);
    fireEvent.click(
      screen.getByRole("button", { name: "Print my table: 2 selections as one PDF" }),
    );
    expect(openToPrint).toHaveBeenCalledOnce();
  });
});
