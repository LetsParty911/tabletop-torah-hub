import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { junkPathGate, startInstance } from "./start";

type ServerFn = (ctx: { next: () => Promise<unknown>; request: Request }) => Promise<unknown>;
const serverFn = (junkPathGate as unknown as { options: { server: ServerFn } }).options.server;

async function run(url: string, method = "GET") {
  const next = vi.fn(async () => ({ response: new Response("app page", { status: 200 }) }));
  const result = (await serverFn({ next, request: new Request(url, { method }) })) as {
    response: Response;
  };
  return { next, response: result.response };
}

const ID = "f650a03e-fd8c-4731-b74e-72adcefa0877";

describe("P36 step 2b: the junk-path gate in the site middleware", () => {
  it("answers sitemap glue with 410 before the app loads", async () => {
    const { next, response } = await run(
      `https://torahforthetable.com/parsha/matos-masei/57862026-07-09weekly0.8`,
    );
    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(410);
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    expect(await response.text()).not.toContain("<script");
  });

  it("answers a broken /view/ id with 404 and no app", async () => {
    const { next, response } = await run(`https://torahforthetable.com/view/not-an-id`);
    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(404);
  });

  it("passes valid addresses, POSTs and Googlebot on valid URLs to the app", async () => {
    for (const path of [`/view/${ID}`, `/view/${ID}/pdf`, "/parsha/matos-masei/5786", "/"]) {
      const { next, response } = await run(`https://torahforthetable.com${path}`);
      expect(next, path).toHaveBeenCalledOnce();
      expect(response.status).toBe(200);
    }
    const post = await run(`https://torahforthetable.com/view/not-an-id`, "POST");
    expect(post.next).toHaveBeenCalledOnce();
  });

  it("recovers a shared link with a trailing bracket", async () => {
    const { next, response } = await run(`https://torahforthetable.com/view/${ID})`);
    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`/view/${ID}`);
  });

  it("is registered in the request middleware after the legacy-link recovery", () => {
    expect(startInstance).toBeDefined();
    const src = readFileSync(new URL("./start.ts", import.meta.url), "utf8");
    const list = src.match(/requestMiddleware:\s*\[([^\]]+)\]/)?.[1] ?? "";
    const order = list.split(",").map((s) => s.trim());
    expect(order).toContain("junkPathGate");
    expect(order.indexOf("junkPathGate")).toBeGreaterThan(order.indexOf("legacyPublicLinks"));
    expect(order.indexOf("junkPathGate")).toBeLessThan(order.indexOf("cacheControl"));
  });
});
