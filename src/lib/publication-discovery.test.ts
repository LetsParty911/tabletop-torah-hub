import { describe, expect, it } from "vitest";
import { PUBLICATION_DISCOVERY_TOPICS, discoveryTopicLinks, publicationDiscoveryTopic } from "./publication-discovery";
import { TFTT_ORIGINAL_EDITION_SERIES } from "./tftt-originals";

describe("canonical publication discovery", () => {
  it("covers each active original exactly once and in editorial order", () => {
    expect(PUBLICATION_DISCOVERY_TOPICS.map(t => t.id)).toEqual(TFTT_ORIGINAL_EDITION_SERIES.map(s => s.id));
  });
  it("provides unique search titles and useful descriptions without creating duplicate URLs", () => {
    expect(new Set(PUBLICATION_DISCOVERY_TOPICS.map(t => t.title)).size).toBe(9);
    expect(new Set(discoveryTopicLinks(PUBLICATION_DISCOVERY_TOPICS.map(t => t.id)).map(t => t.slug)).size).toBe(9);
    for (const topic of PUBLICATION_DISCOVERY_TOPICS) {
      expect(topic.introduction.length).toBeGreaterThan(60);
      expect(topic.tableTip.length).toBeGreaterThan(60);
      expect(discoveryTopicLinks(topic.relatedIds)).toHaveLength(3);
      expect(topic.relatedIds).not.toContain(topic.id);
    }
  });
  it("does not assign original copy to unknown or third-party publications", () => {
    expect(publicationDiscoveryTopic(null)).toBeUndefined();
    expect(publicationDiscoveryTopic("unrelated-id")).toBeUndefined();
    expect(discoveryTopicLinks(["unrelated-id"])).toEqual([]);
  });
});
