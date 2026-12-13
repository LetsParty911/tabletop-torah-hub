import { cleanup, fireEvent, render, screen, act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InstallAppButton } from "./InstallAppButton";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Home screen installation", () => {
  it("offers manual instructions when the native prompt is unavailable", () => {
    render(<InstallAppButton showInstructions />);
    fireEvent.click(screen.getByText("Add to Home Screen"));
    expect(screen.getByText("iPhone / iPad:")).toBeTruthy();
    expect(screen.getByText("Android:")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Install Torah For The Table app" })).toBeNull();
  });

  it("opens the native prompt only on click and hides after installation", async () => {
    render(<InstallAppButton showInstructions />);
    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt, userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    act(() => { window.dispatchEvent(event); });
    expect(prompt).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Add to Home Screen"));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Install Torah For The Table app" })); });
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Add to Home Screen")).toBeNull();
  });

  it("hides the offer in an installed standalone app", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    render(<InstallAppButton showInstructions />);
    expect(screen.queryByText("Add to Home Screen")).toBeNull();
  });
});
