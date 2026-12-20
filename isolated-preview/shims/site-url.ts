export const SITE_URL = "https://example.invalid";
export const absoluteUrl = (path: string) => SITE_URL + (path.startsWith("/") ? path : "/" + path);