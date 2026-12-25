// Records that the site's own JavaScript failed, so broken pages show up in
// analytics. Only a controlled category, the error class and the script's path
// are kept: never the message, the stack, a query string or anything typed.
// Errors from extensions, in-app browsers and other sites' scripts are ignored.
import { trackFp } from "./first-party-analytics";

/** A page that fails in a loop must not flood the store. */
const MAX_PER_PAGE_LOAD = 3;
const CHUNK = /dynamically imported module|importing a module script failed|loading chunk/i;

export type ScriptErrorRecord = {
  error_code: "js_error" | "chunk_load_failed";
  error_type: string;
  script_path: string;
};

export function scriptErrorRecord(
  error: unknown,
  filename: string,
  origin: string,
): ScriptErrorRecord | null {
  const failure = error instanceof Error ? error : null;
  const chunk = CHUNK.test(failure?.message ?? "");
  const source = filename || failure?.stack?.match(/https?:\/\/[^\s)]+/)?.[0] || "";
  let path = "";
  try {
    const url = new URL(source);
    if (url.origin === origin) path = url.pathname.replace(/(:\d+)+$/, "").slice(0, 200);
  } catch {
    /* no readable source */
  }
  if (!path && !chunk) return null;
  const name = failure?.name ?? "";
  return {
    error_code: chunk ? "chunk_load_failed" : "js_error",
    error_type: /^[A-Za-z]{1,40}$/.test(name) ? name : "Error",
    script_path: path,
  };
}

export function startScriptErrorWatcher(): () => void {
  if (typeof window === "undefined") return () => {};
  const sent = new Set<string>();
  const record = (error: unknown, filename: string) => {
    const found = scriptErrorRecord(error, filename, window.location.origin);
    if (!found) return;
    const key = `${found.error_code}|${found.error_type}|${found.script_path}`;
    if (sent.has(key) || sent.size >= MAX_PER_PAGE_LOAD) return;
    sent.add(key);
    trackFp("error", { metadata: found });
  };
  const onError = (event: ErrorEvent) => record(event.error, event.filename);
  const onRejection = (event: PromiseRejectionEvent) => record(event.reason, "");
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
