import { describe, expect, it } from "vitest";
import { classifySessions, CLASSIFIER_COLUMNS, type SessionEventRow } from "./human-sessions";
import { COMBINE_ON } from "./newcomer-data.server";
import { DARKA_AGENT_IPS, isDarkaAgentAddress } from "./traffic-confidence";

const t0 = Date.parse("2026-12-30T21:00:00Z");
function ev(
  session: string,
  name: string,
  offsetMs: number,
  extra: Partial<SessionEventRow> = {},
): SessionEventRow {
  return {
    event_name: name,
    occurred_at: new Date(t0 + offsetMs).toISOString(),
    visitor_id: `v-${session}`,
    session_id: session,
    device_type: "desktop",
    source_group: "Direct",
    as_organization: "The Constant Company, LLC",
    city: "Piscataway",
    region: "New Jersey",
    country: "US",
    ...extra,
  };
}

describe("Darka Agent's own server address (P21)", () => {
  it("matches the exact address only", () => {
    expect(DARKA_AGENT_IPS).toEqual(["45.63.18.99"]);
    expect(isDarkaAgentAddress("45.63.18.99")).toBe(true);
    expect(isDarkaAgentAddress(" 45.63.18.99 ")).toBe(true);
    expect(isDarkaAgentAddress("::ffff:45.63.18.99")).toBe(true);
    expect(isDarkaAgentAddress("45.63.18.98")).toBe(false);
    expect(isDarkaAgentAddress("45.63.18.9")).toBe(false);
    expect(isDarkaAgentAddress("45.63.18.990")).toBe(false);
    expect(isDarkaAgentAddress("145.63.18.99")).toBe(false);
    expect(isDarkaAgentAddress("")).toBe(false);
    expect(isDarkaAgentAddress(null)).toBe(false);
    expect(isDarkaAgentAddress(undefined)).toBe(false);
  });

  it("sets 45.63.18.99 aside as internal, keeps 45.63.18.98 on the same network and city as a reader", () => {
    const rows: SessionEventRow[] = [
      ev("darka", "page_view", 0, { ip_address: "45.63.18.99" }),
      ev("darka", "human_signal", 1_000, { ip_address: "45.63.18.99" }),
      ev("darka", "publication_click", 2_000, { ip_address: "45.63.18.99" }),
      ev("neighbour", "page_view", 0, { ip_address: "45.63.18.98" }),
      ev("neighbour", "human_signal", 1_000, { ip_address: "45.63.18.98" }),
      ev("neighbour", "publication_click", 2_000, { ip_address: "45.63.18.98" }),
    ];
    const result = classifySessions(rows);
    expect(result.confidence.get("darka")).toBe("internal_test");
    expect(result.humanIds.has("darka")).toBe(false);
    expect(result.sessions.get("darka")?.events).toBe(3);
    expect(result.sessions.get("darka")?.internalOrigin).toBe("owner_confirmed_qa");
    expect(result.confidence.get("neighbour")).not.toBe("internal_test");
    expect(result.humanIds.has("neighbour")).toBe(true);
    expect(result.internalOrigins.owner_confirmed_qa).toBe(1);
  });

  it("marks the whole visit when only one of its events came from the address", () => {
    const rows: SessionEventRow[] = [
      ev("mixed", "page_view", 0, { ip_address: "203.0.113.7" }),
      ev("mixed", "publication_click", 1_000, { ip_address: "45.63.18.99" }),
    ];
    expect(classifySessions(rows).confidence.get("mixed")).toBe("internal_test");
  });

  it("an owner-device marker still wins as the reason", () => {
    const rows = [ev("both", "page_view", 0, { ip_address: "45.63.18.99", is_internal: true })];
    expect(classifySessions(rows).sessions.get("both")?.internalOrigin).toBe("owner_device");
  });

  it("loaders read the address, the newcomer card preserves the address and ASN", () => {
    expect(CLASSIFIER_COLUMNS).toContain("ip_address");
    expect(COMBINE_ON).toContain("ip_address");
    expect(COMBINE_ON).toContain("asn");
  });
});
