/**
 * P22: browser security headers for HTML pages.
 *
 * - Content-Security-Policy is sent REPORT-ONLY first: browsers log what a
 *   policy would block, nothing is blocked. Tighten and enforce later.
 * - frame-ancestors is enforced only on the public domain, so the site cannot
 *   be framed by other sites; preview and editor domains are left alone.
 * - Permissions-Policy turns off device features the site never uses.
 */
const REPORT_ONLY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://*.google-analytics.com https://*.clarity.ms https://unpkg.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://*.clarity.ms https://www.hebcal.com https://unpkg.com",
  "frame-src 'self' blob: https://*.supabase.co https://www.googletagmanager.com",
  "media-src 'self' blob: https:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

export const PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), browsing-topics=()";

export function isPublicSiteHost(hostname: string): boolean {
  return /^(?:www\.)?torahforthetable\.com$/i.test(hostname);
}

/** Adds the P22 headers to an HTML response's header set (in place). */
export function applyDocumentSecurityHeaders(headers: Headers, hostname: string): Headers {
  headers.set("Content-Security-Policy-Report-Only", REPORT_ONLY_POLICY);
  headers.set("Permissions-Policy", PERMISSIONS_POLICY);
  if (isPublicSiteHost(hostname)) {
    headers.set("Content-Security-Policy", "frame-ancestors 'self'");
    headers.set("X-Frame-Options", "SAMEORIGIN");
  }
  return headers;
}
