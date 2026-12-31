import { cleanUploadedDisplayTitle, cleanUploadedTitlePrefix, tidyFilenameLikeTitle } from "@/lib/pdf-display-title";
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

/** The reported synopsis is unverified for this specific article. Hide only
 * the identified mismatched metadata until the source PDF is editorially checked.
 * Preserve any other synopsis and all author text.
 */
export function safePublicationDescription(title: string | null | undefined, copy: string | null | undefined): string | null {
  if (!copy?.trim()) return null;
  const normalized = cleanUploadedTitlePrefix(copy.trim());
  const article = title ? cleanUploadedDisplayTitle(title) : "";
  if (article.startsWith("Shmoozing During the Rabbi’s Speech") &&
      /Yaakov[’']s unwavering belief in Yosef/i.test(normalized) &&
      /parent[’']s trust and example/i.test(normalized)) return null;
  return normalized;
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
  const body = standardizeCopy(safePublicationDescription(title, copy))?.trim();
  if (!body) return null;
  const name = title ? cleanUploadedDisplayTitle(title) : undefined;
  if (!name) return body;

  // Do not prepend the name twice or alter a proper name's capitalization.
  const alreadyNamed =
    body.slice(0, name.length).toLocaleLowerCase() === name.toLocaleLowerCase() &&
    (body.length === name.length || /^[\s,.:;!?—–-]/.test(body.slice(name.length)));
  if (alreadyNamed) return name + stripFileArtifact(body.slice(name.length));

  // The copy may open with the title as it was uploaded, before the display tidy
  // (P26 item 6: "… R Yehuda Zev Klein Shemos 5787 explores …"). Take the longest
  // opening that tidies to the shown name, so the name is never written twice.
  const lowerName = name.toLocaleLowerCase();
  let uploadedEnd = -1;
  for (let i = 1; i <= Math.min(body.length, name.length + 40); i++) {
    if (i < body.length && !/[\s,.:;!?]/.test(body[i]!)) continue;
    if (tidyFilenameLikeTitle(body.slice(0, i)).toLocaleLowerCase() === lowerName) uploadedEnd = i;
  }
  if (uploadedEnd > 0) return name + stripFileArtifact(body.slice(uploadedEnd));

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

/** Concise, display-only benefits for the nine active TFTT originals.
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
  [FORTHCOMING_TFTT_ORIGINALS.pictures.id, "An illustrated journey through the Parsha and Rashi."],
  [FORTHCOMING_TFTT_ORIGINALS.puzzles.id, "Solve interactive Parsha puzzles together, without writing."],
] as const;

/** Homepage cards prefer supplied issue-specific editorial copy. The approved
 * series benefit is a fallback when an original has no issue copy.
 * Never modify stored metadata or the underlying PDF.
 */
export function homepageCardDescription(resource: {
  title?: string | null;
  publication_id?: string | null;
  summary_quick?: string | null;
  subtitle?: string | null;
  description?: string | null;
}): string | null {
  const benefit = resource.publication_id
    ? ORIGINAL_CARD_BENEFITS.find(([id]) => id === resource.publication_id)?.[1]
    : undefined;
  return [resource.summary_quick, resource.subtitle, resource.description]
    .map(copy => safePublicationDescription(resource.title, copy))
    .find(copy => !!copy) ?? benefit ?? null;
}


/** Only normalize the observed, explicitly credited filename convention.
 * Do not remove ordinary hyphens or infer authors from arbitrary titles.
 * Preserve raw titles and publishers for identity and analytics.
 */
export function homepageDisplayHeading(title: string, publisher: string | null) {
  const normalizedTitle = cleanUploadedDisplayTitle(title);
  // Only split the expressly credited, documented Klein title. Otherwise keep
  // the original publisher metadata and the normalized title together.
  if (normalizedTitle === "Reb Nosson Tzvi’s Legendary Phrase — R' Yehuda Zev Klein") {
    return { title: "Reb Nosson Tzvi’s Legendary Phrase", publisher: "R' Yehuda Zev Klein" };
  }
  const match = normalizedTitle.match(/^(.+?)[\s—–-]+Nissi[\s-]+Merenstein(?:\.pdf)?\s*$/i);
  if (!match) return { title: normalizedTitle, publisher };
  const heading = match[1]!.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return heading ? { title: heading, publisher: "Nissi Merenstein" } : { title, publisher };
}
