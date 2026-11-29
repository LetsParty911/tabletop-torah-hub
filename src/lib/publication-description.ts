import { standardizeCopy } from "@/lib/standardize-copy";
import { TFTT_ORIGINAL_SERIES, FORTHCOMING_TFTT_ORIGINALS } from "@/lib/tftt-originals";

/**
 * Upload file-name leftover that sometimes follows the title in generated
 * descriptions, e.g. "… R Yehuda Zev Klein Corrected explores …". Removed only
 * as the first word and when directly followed by a lowercase word, so real
 * wording is never touched.
 */
const FILE_ARTIFACT_LEAD = /^\s+(?:Corrected|CORRECTED)(?=\s+[a-z])/;

function stripFileArtifact(rest: string): string {
  return rest.replace(FILE_ARTIFACT_LEAD, "");
}

/**
 * Begin public-facing descriptions and summaries with the displayed title.
 *
 * This changes presentation only, leaving editorial database fields,
 * publication names, PDFs and original author text unchanged.
 */
export function leadWithPublicationTitle(
  title: string | null | undefined,
  copy: string | null | undefined,
): string | null {
  const body = standardizeCopy(copy)?.trim();
  if (!body) return null;
  const name = title?.trim();
  if (!name) return body;

  // Do not prepend the name twice or alter a proper name's capitalization.
  const alreadyNamed =
    body.slice(0, name.length).toLocaleLowerCase() === name.toLocaleLowerCase() &&
    (body.length === name.length || /^[\s,.:;!?—–-]/.test(body.slice(name.length)));
  if (alreadyNamed) return name + stripFileArtifact(body.slice(name.length));

  // A description that opens with the leftover file-name word ("Corrected explores…").
  if (FILE_ARTIFACT_LEAD.test(" " + body)) return name + stripFileArtifact(" " + body);

  // Replace the impersonal subject and retain the existing descriptive verb.
  const genericSubject = body.match(
    /^(?:(?:this|the)\s+(?:publication|dvar torah|torah sheet|essay|article|piece|story|pdf|drasha|issue|sheet))\b/i,
  );
  if (genericSubject) return name + body.slice(genericSubject[0].length);

  // Retain the existing characterization rather than fabricating new claims.
  if (/^an?\s+publication\s+featuring\b/i.test(body)) {
    return name + body.replace(/^an?\s+publication\s+featuring\b/i, " features");
  }
  if (/^an?\s+collection\s+of\b/i.test(body)) {
    return name + " offers " + body[0].toLowerCase() + body.slice(1);
  }
  if (/^an?\s+/i.test(body)) {
    return name + " is " + body[0].toLowerCase() + body.slice(1);
  }
  if (/^(?:weekly|daily|short|brief|source-based|two pages of|three pages of)\b/i.test(body)) {
    return name + " features " + body[0].toLowerCase() + body.slice(1);
  }

  // For a sentence without a safely replaceable subject, use a readable
  // title-first separator instead of forcing potentially incorrect grammar.
  return name + " — " + body;
}

/** Concise, display-only benefits for the seven active TFTT originals.
 * Use canonical catalog identity, not title matching. These lines describe
 * the series, not unverified details of an individual weekly issue.
 */
const ORIGINAL_CARD_BENEFITS = [
  [TFTT_ORIGINAL_SERIES[0].id, "Test your parsha knowledge with questions and answers sourced from Rashi."],
  [TFTT_ORIGINAL_SERIES[1].id, "Share inspiring Torah stories and spark meaningful family discussions."],
  [TFTT_ORIGINAL_SERIES[2].id, "Discover overlooked insights from classical meforshim."],
  [TFTT_ORIGINAL_SERIES[3].id, "One Ramban, fully unpacked."],
  [FORTHCOMING_TFTT_ORIGINALS.chizkuni.id, "Discover distinctive explanations of familiar pesukim."],
  [FORTHCOMING_TFTT_ORIGINALS.medrash.id, "Explore the remarkable teachings of Chazal behind the parsha."],
  [FORTHCOMING_TFTT_ORIGINALS.questions.id, "Challenging questions. Classical Torah sources. Surprising answers."],
] as const;

/** Homepage cards only. Third-party and historical copy remains the supplied
 * edition text (first nonblank value). Never alter stored descriptions, PDFs,
 * or the longer edition-specific summaries on reader pages.
 */
export function homepageCardDescription(resource: {
  publication_id?: string | null;
  summary_quick?: string | null;
  subtitle?: string | null;
  description?: string | null;
}): string | null {
  const benefit = resource.publication_id
    ? ORIGINAL_CARD_BENEFITS.find(([id]) => id === resource.publication_id)?.[1]
    : undefined;
  if (benefit) return benefit;
  return [resource.summary_quick, resource.subtitle, resource.description]
    .find(copy => !!copy?.trim())?.trim() ?? null;
}

/**
 * Limit the homepage preview at a complete word boundary, independent of
 * viewport width. A single long word is retained rather than cut in half.
 * Stored editorial copy and the full reader-page description are unchanged.
 */
export function wordSafeExcerpt(copy: string, maxCharacters = 180): string {
  const text = copy.trim();
  const chars = Array.from(text);
  const limit = Math.max(1, Math.floor(maxCharacters));
  if (chars.length <= limit) return text;

  let end = limit;
  while (end > 0 && !/\s/u.test(chars[end] ?? "")) end--;
  if (end === 0) {
    // A first word longer than the budget must still be shown intact.
    end = limit;
    while (end < chars.length && !/\s/u.test(chars[end] ?? "")) end++;
  }
  if (end >= chars.length) return text;
  return chars.slice(0, end).join("").trimEnd() + "…";
}

export function homepageCardExcerpt(resource: Parameters<typeof homepageCardDescription>[0]): string | null {
  const description = homepageCardDescription(resource);
  return description ? wordSafeExcerpt(description) : null;
}
