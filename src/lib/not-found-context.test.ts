import { describe, expect, it } from "vitest";
import { notFoundContext, notFoundPathKind } from "./not-found-context";

const ID = "dfe9d4e2-958c-4814-866e-d07b94c07a09";
const SITE = "https://torahforthetable.com";

describe("page-not-found context", () => {
  it("describes the shape of the missing address", () => {
    expect(notFoundPathKind(`/${ID}`)).toBe("bare_id");
    expect(notFoundPathKind(`/view/${ID}/nope`)).toBe("contains_id");
    expect(notFoundPathKind("/wp-login.php")).toBe("other");
  });

  it("keeps the linking page without query strings or private tokens", () => {
    expect(notFoundContext(`/${ID}`, `${SITE}/archive?q=secret`, SITE)).toEqual({
      path_kind: "bare_id",
      referrer_path: "/archive",
    });
    expect(notFoundContext("/x", `${SITE}/manage-table/abc123`, SITE)).toEqual({
      path_kind: "other",
      referrer_path: "/manage-table/[private]",
    });
    expect(notFoundContext("/x", "https://mail.example.com/u/0/?id=9", SITE)).toEqual({
      path_kind: "other",
      referrer_site: "mail.example.com",
    });
    expect(notFoundContext("/x", "", SITE)).toEqual({ path_kind: "other" });
  });
});
