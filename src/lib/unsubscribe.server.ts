// Turning a subscriber off must work whether or not the mailing-list table
// has the optional unsubscribed_at column: where it is absent, writing it is
// rejected and the reader's unsubscribe request would fail.
type UpdateResult = { error: { code?: string; message?: string } | null };
type SubscriberTable = {
  update: (values: Record<string, unknown>) => {
    eq: (column: string, value: string) => PromiseLike<UpdateResult> & {
      eq: (column: string, value: boolean) => PromiseLike<UpdateResult>;
    };
  };
};

export function isMissingUnsubscribedAt(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "PGRST204" || error.code === "42703" || /unsubscribed_at/i.test(error.message ?? "");
}

export async function markUnsubscribed(
  table: SubscriberTable,
  column: "id" | "unsubscribe_token",
  value: string,
  options: { onlyActive?: boolean } = {},
): Promise<UpdateResult> {
  const run = (values: Record<string, unknown>) => {
    const query = table.update(values).eq(column, value);
    return options.onlyActive ? query.eq("active", true) : query;
  };
  const first = await run({ active: false, unsubscribed_at: new Date().toISOString() });
  if (!isMissingUnsubscribedAt(first.error)) return first;
  return run({ active: false });
}
