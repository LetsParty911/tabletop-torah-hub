import { TFTT_ORIGINAL_SERIES, FORTHCOMING_TFTT_ORIGINALS, tfttOriginalSeriesById } from "./tftt-originals";
import { canonicalPublicationSlug } from "./publication-slug";

type DiscoveryTopic = {
  id: string;
  title: string;
  introduction: string;
  tableTip: string;
  relatedIds: readonly string[];
};

const qa = TFTT_ORIGINAL_SERIES[0].id;
const stories = TFTT_ORIGINAL_SERIES[1].id;
const margins = TFTT_ORIGINAL_SERIES[2].id;
const ramban = TFTT_ORIGINAL_SERIES[3].id;
const pictures = FORTHCOMING_TFTT_ORIGINALS.pictures.id!;
const puzzles = FORTHCOMING_TFTT_ORIGINALS.puzzles.id!;
const questions = FORTHCOMING_TFTT_ORIGINALS.questions.id!;
const medrash = FORTHCOMING_TFTT_ORIGINALS.medrash.id!;
const chizkuni = FORTHCOMING_TFTT_ORIGINALS.chizkuni.id!;

/** Intent-specific editorial introductions for existing canonical publication
 * pages. Never infer publication identity from a filename or search phrase. */
export const PUBLICATION_DISCOVERY_TOPICS: readonly DiscoveryTopic[] = [
  { id: pictures, title: "Illustrated Parsha for Children and Families",
    introduction: "Explore the weekly Parsha in pictures, with key events, Rashi insights and a discovery question. A one-page printable guide helps children and families follow the story together.",
    tableTip: "Let a child retell the pictures in order. Then find a detail in the pictures that connects to a pasuk or a Rashi and discuss what it adds to the story.",
    relatedIds: [qa, puzzles, stories] },
  { id: qa, title: "Parsha Questions & Answers for Kids and Families",
    introduction: "Find printable Parsha questions and answers based on Rashi. Review the weekly Parsha together, with questions that children and family members can ask and answer aloud.",
    tableTip: "Choose a few questions, give everyone a chance to answer, and then look at the Rashi cited on the sheet. Ask why Rashi needed to explain that detail.",
    relatedIds: [pictures, puzzles, stories] },
  { id: puzzles, title: "Printable Parsha Puzzles for Shabbos",
    introduction: "Find printable Parsha puzzles for children and families, with visual challenges, Torah discovery and reasoning. Solve them aloud or by pointing, without writing; answers are included.",
    tableTip: "Start with a visual puzzle, let younger children explain what they notice, then work through a harder challenge together. Use the answer key to check your reasoning.",
    relatedIds: [qa, pictures, stories] },
  { id: stories, title: "Parsha Stories for Children and the Shabbos Table",
    introduction: "Find source-based Torah stories from Chazal and Tanach, retold for the Shabbos table. Each story has a discussion question so children and families can participate.",
    tableTip: "Read one story aloud. Ask what happened, why the person acted that way, and how the lesson might apply in your family. Let each child offer an answer.",
    relatedIds: [pictures, qa, medrash] },
  { id: questions, title: "In-Depth Parsha Questions for Torah Discussion",
    introduction: "Explore difficult Parsha questions through classical Torah sources and careful analysis. Printable editions are designed for readers who want to go beyond a first reading of the pesukim.",
    tableTip: "Read the question before looking at the answer. Identify the textual difficulty, suggest an explanation, and then compare it with the sources presented in the edition.",
    relatedIds: [ramban, chizkuni, margins] },
  { id: ramban, title: "Ramban on the Weekly Parsha",
    introduction: "Learn one Ramban in depth through a printable, source-based explanation of his commentary on the weekly Parsha, with a question to bring to the Shabbos table.",
    tableTip: "Read the pasuk and the Ramban in the edition. Identify the question he is addressing, follow his explanation, and try to restate his approach in your own words.",
    relatedIds: [chizkuni, questions, margins] },
  { id: medrash, title: "Medrash Insights on the Weekly Parsha",
    introduction: "Explore source-based teachings of Chazal that illuminate the people, events and meaning of the weekly Parsha. Read the printable edition and discuss what the Medrash adds.",
    tableTip: "Read the relevant pesukim first. Then identify what the Medrash adds to the narrative, and discuss the significance of that teaching without confusing it with the plain text of the pasuk.",
    relatedIds: [stories, questions, margins] },
  { id: chizkuni, title: "Chizkuni Insights on the Weekly Parsha",
    introduction: "Explore the Chizkuni's distinctive explanations of Torah passages and textual difficulties, with printable weekly editions for deeper learning.",
    tableTip: "Read the pasuk, notice the difficulty addressed by the Chizkuni, and explain how his reading resolves it. Compare with another Meforash only after understanding his approach.",
    relatedIds: [ramban, margins, questions] },
  { id: margins, title: "Parsha Insights from Classical Meforshim",
    introduction: "Discover insights from classical Meforshim that are easily overlooked when reading the weekly Parsha. Printable editions offer focused commentary and a question for the table.",
    tableTip: "Choose one commentary, read its source, and ask what detail of the pasuk becomes clearer. Share that insight in a short explanation at the table.",
    relatedIds: [chizkuni, ramban, questions] },
];

export function publicationDiscoveryTopic(id: string | null | undefined): DiscoveryTopic | undefined {
  return PUBLICATION_DISCOVERY_TOPICS.find(topic => topic.id === id);
}

export function discoveryPublicationLink(id: string) {
  const series = tfttOriginalSeriesById(id);
  return series ? { id: series.id, title: series.title, slug: canonicalPublicationSlug({ id: series.id, name: series.title }) } : null;
}

export function discoveryTopicLinks(ids: readonly string[]) {
  return ids.flatMap(id => {
    const link = discoveryPublicationLink(id);
    return link ? [link] : [];
  });
}
