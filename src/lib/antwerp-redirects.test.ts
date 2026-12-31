import { describe, expect, it } from "vitest";
import { AE_REDIRECT_TARGET, AW_REDIRECT_TARGET, AG_REDIRECT_TARGET, canonicalAntwerpReferralSource } from "./antwerp-redirects";
import { Route as Ae } from "@/routes/ae";
import { Route as Aw } from "@/routes/aw";
import { Route as Ag } from "@/routes/ag";

describe("Antwerp Bulletin short links", () => {
  it.each([
    ["/aw", Aw, AW_REDIRECT_TARGET, "whatsapp"],
    ["/ae", Ae, AE_REDIRECT_TARGET, "email"],
  ])("%s redirects to its tagged link", async (_path, route, target, medium) => {
    const handlers = (route.options as any).server.handlers;
    const response: Response = await handlers.GET();
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(target);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(target).toBe(
      "https://torahforthetable.com/?utm_source=antwerp_bulletin&utm_medium=" + medium +
        "&utm_campaign=antwerp_launch_5787",
    );
  });
});

it("keeps /ag canonical and aliases only the historical campaign in reporting", async () => {
  const response: Response = await (Ag.options as any).server.handlers.GET();
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe(AG_REDIRECT_TARGET);
  expect(canonicalAntwerpReferralSource("antwerp_glaskopf","referral","antwerp_launch_5787")).toBe("antwerp_groskopf");
  expect(canonicalAntwerpReferralSource("antwerp_glaskopf","email","other")).toBe("antwerp_glaskopf");
});
