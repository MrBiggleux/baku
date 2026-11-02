// Heading anchors as GitHub makes them (`## Getting started` → `#getting-started`), so that the
// links of a README work the same in Baku and on GitHub. Pure, tested.

/**
 * Anchor of a heading text: lower case, punctuation and symbols (emoji included) removed,
 * spaces turned into hyphens. Letters of every script and digits are kept.
 */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');
}

/** Anchors of one document: the second "Usage" becomes `usage-1`, the third `usage-2`. */
export class Slugger {
  private readonly seen = new Map<string, number>();

  slug(text: string): string {
    const base = slugify(text);
    let slug = base;
    let count = this.seen.get(base) ?? 0;
    while (this.seen.has(slug)) slug = `${base}-${++count}`;
    this.seen.set(base, count);
    this.seen.set(slug, 0);
    return slug;
  }
}
