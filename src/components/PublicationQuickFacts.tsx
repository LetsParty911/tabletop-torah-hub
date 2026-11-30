/** Brief, source-grounded reading cues shown before each publication's description. */
type PublicationQuickFactsProps = {
  audience?: string | null;
  format?: string | null;
  length?: string | null;
};

type QuickFact = { key: "audience" | "format" | "length"; text: string };

export function getPublicationQuickFacts({ audience, format, length }: PublicationQuickFactsProps): QuickFact[] {
  const facts: QuickFact[] = [];
  const who = audience?.trim();
  const kind = format?.trim();
  const size = length?.trim();
  if (who) facts.push({ key: "audience", text: /^for\s/i.test(who) ? who : `For ${who}` });
  if (kind) facts.push({ key: "format", text: kind });
  if (size) facts.push({ key: "length", text: size });
  return facts;
}

export function PublicationQuickFacts(props: PublicationQuickFactsProps) {
  const facts = getPublicationQuickFacts(props);
  if (facts.length === 0) return null;
  return (
    <ul role="list" aria-label="Selection at a glance" className="mt-1 flex flex-wrap items-baseline gap-x-1 text-sm leading-snug text-muted-foreground">
      {facts.map((fact, index) => (
        <li key={fact.key} className="inline-flex items-baseline gap-1">
          {index > 0 && <span aria-hidden="true">·</span>}
          <span className={fact.key === "audience" ? "font-semibold text-primary" : undefined}>{fact.text}</span>
        </li>
      ))}
    </ul>
  );
}
