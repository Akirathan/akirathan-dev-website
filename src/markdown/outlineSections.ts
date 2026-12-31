import type { MarkdownHeading } from 'astro';
import { REFERENCES_ID } from './externalLinks';

export interface OutlineEntry {
  slug: string;
  text: string;
}

/** An `h2` of an article with the `h3` headings below it. */
export interface OutlineSection extends OutlineEntry {
  children: OutlineEntry[];
}

/** The two levels of the outline. Deeper headings and the references section stay out. */
export function outlineSections(headings: MarkdownHeading[]): OutlineSection[] {
  const sections: OutlineSection[] = [];
  let current: OutlineSection | null = null;
  for (const { depth, slug, text } of headings) {
    if (depth === 2) {
      current = slug === REFERENCES_ID ? null : { slug, text, children: [] };
      if (current) {
        sections.push(current);
      }
    } else if (depth === 3 && current) {
      current.children.push({ slug, text });
    }
  }
  return sections;
}

export function shouldOutlineBeVisible(sections: OutlineSection[]): boolean {
  return sections.length >= 2;
}
