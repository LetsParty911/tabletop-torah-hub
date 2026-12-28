/**
 * The column a query failed on, but only when the database or API confirms the
 * column does not exist. Timeouts, permission failures and network errors
 * return null: they say nothing about which columns a project has.
 */
export function missingColumnName(error: { code?: string; message?: string } | null | undefined): string | null {
  if (!error || (error.code !== "42703" && error.code !== "PGRST204")) return null;
  const message = error.message ?? "";
  const match =
    message.match(/column "?(?:[a-z0-9_]+\.)?([a-z0-9_]+)"? (?:of relation [^ ]+ )?does not exist/i) ??
    message.match(/find the '([a-z0-9_]+)' column/i);
  return match?.[1] ?? null;
}
