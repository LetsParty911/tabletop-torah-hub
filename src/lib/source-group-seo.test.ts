import { describe, expect, it } from "vitest";
import { normalizeSourceGroup } from "./source-group";
describe("SEO and AI attribution", () => {
  const classify = (host: string | null, source: string | null = null, medium: string | null = null) => normalizeSourceGroup({referrer_host:host,utm_source:source,utm_medium:medium,utm_campaign:null});
  it.each(["chatgpt.com","chat.openai.com","claude.ai","www.perplexity.ai","gemini.google.com","copilot.microsoft.com","grok.com"])("classifies %s as AI", host => expect(classify(host)).toBe("AI Assistants"));
  it.each(["www.bing.com","duckduckgo.com","search.yahoo.com","www.ecosia.org"])("classifies %s as search", host => expect(classify(host)).toBe("Other Search Engines"));
  it("preserves existing categories and rejects lookalikes", () => {
    expect(classify("www.google.com")).toBe("Google");
    expect(classify("mail.google.com")).toBe("Email");
    expect(classify(null,"shul","poster")).toBe("Shul Poster");
    expect(classify(null,"whatsapp")).toBe("WhatsApp");
    expect(classify(null)).toBe("Direct");
    expect(classify("chatgpt.com.example.org")).toBe("Other Referral");
    expect(classify(null,"chatgpt.com")).toBe("AI Assistants");
  });
});
