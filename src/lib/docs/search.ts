import { DOC_PAGES } from "./content";

export interface DocHit {
  slug: string;
  title: string;
  description: string;
  category: string;
}

/** Plain word search over the docs: title counts most, then description, then body. */
export function searchDocs(query: string, limit = 6): DocHit[] {
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9@.]+/)
    .filter((w) => w.length >= 2)
    .slice(0, 8);
  if (words.length === 0) return [];
  const scored = DOC_PAGES.map((p) => {
    const title = p.title.toLowerCase();
    const desc = p.description.toLowerCase();
    const body = p.sections
      .map((s) => [s.title, ...(s.paragraphs || []), ...(s.bullets || []), ...(s.steps || []).map((x) => `${x.title} ${x.body}`)].join(" "))
      .join(" ")
      .toLowerCase();
    let score = 0;
    for (const w of words) {
      if (title.includes(w)) score += 5;
      if (desc.includes(w)) score += 3;
      if (body.includes(w)) score += 1;
    }
    return { p, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return scored.map(({ p }) => ({ slug: p.slug, title: p.title, description: p.description, category: p.category }));
}
