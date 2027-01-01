P42 DRAFT of visitor-alert v12 — NOT deployed. Only `source/cluster.ts` changes; index.ts,
scanner.ts and referral-attribution.ts stay byte-identical to live v11
(index.ts sha256 c5104f11…, scanner.ts 5b75617c…, referral-attribution.ts ab9a8f70…, read 1 Jan 2027).

Change: `isDecemberAutomationCluster` drops the `city === "miami"` condition. Everything else
(ASN 13335, "Cloudflare, Inc.", source Direct, 104.28.x address, exact Chrome 152 Windows UA,
en-US language, no referrer/UTM, exact sec-ch-ua/platform/mobile hints) is unchanged.

Evidence (read-only, 1 Jan 2027): since 31 Dec, 67 first-load alert rows carried the Chrome 152
fingerprint; v11 suppressed 59 and sent 8 only because the city was not Miami (South Fulton 3,
Newark, Reston, Amsterdam, Flower Mound, Montijo). Full fingerprint without the city, last 30 days:
668 sessions, 0 human_signal, 0 heartbeat, 0 scroll_depth.

Deploy = paste this cluster.ts over source/cluster.ts in the dashboard editor and deploy (needs Daniel's yes).
Rollback = paste docs/visitor-alert-live-v11/cluster.ts back.
