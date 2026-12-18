import type { SiteHit } from "./types";

export interface Section { feature_id: string; key: string; heading: string | null; text: string }

/** The search of the docs site without a server: sections that contain every word, at most three for each document. */
export function searchSections(sections: Section[], q: string): SiteHit[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return [];
  const count = new Map<string, number>();
  const hits: (SiteHit & { first: boolean })[] = [];
  for (const s of sections) {
    const heading = (s.heading ?? "").toLowerCase(), text = s.text.toLowerCase();
    const doc = `${s.feature_id}/${s.key}`, n = count.get(doc) ?? 0;
    if (n >= 3 || !words.every((w) => heading.includes(w) || text.includes(w))) continue;
    count.set(doc, n + 1);
    const at = Math.max(0, text.indexOf(words[0]) - 60);
    hits.push({ feature_id: s.feature_id, key: s.key, heading: s.heading, first: words.every((w) => heading.includes(w)),
      text: (at ? "…" : "") + s.text.slice(at, at + 180) + (s.text.length > at + 180 ? "…" : "") });
  }
  return hits.sort((a, b) => Number(b.first) - Number(a.first)).slice(0, 40);
}
