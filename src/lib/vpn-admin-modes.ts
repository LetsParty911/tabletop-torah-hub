// Modes an administrator may choose for VPN checking. Owner decision
// 2026-12-23: visitors are never refused for using a VPN, proxy, Tor or a
// relay, so "block" is not offered and cannot be saved.
import { z } from "zod";

export const VPN_ADMIN_MODES = ["off", "monitor"] as const;
export type VpnAdminMode = (typeof VPN_ADMIN_MODES)[number];
export const vpnAdminModeSchema = z.enum(VPN_ADMIN_MODES);

/** What the admin screen shows: a legacy stored "block" runs as, and reads as, monitor. */
export function displayedVpnMode(stored: unknown): VpnAdminMode {
  return stored === "off" ? "off" : "monitor";
}
