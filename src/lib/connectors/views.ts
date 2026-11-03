// Declared views of the integrations (issue #49): lists and details described as data, then
// drawn by generic components (components/connectors/views.tsx). The integrations map their
// items to these shapes in pure functions (jira.ts, github.ts, confluence.ts), as the built-in
// plugins of ADR 0010 will: a plugin sends data, Baku renders it with its themes and keyboard.

/** Colour of a badge: a semantic token of the theme, never a colour. */
export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'accent';

export interface Badge {
  text: string;
  tone: Tone;
  /** Accessible description when the text alone is not enough ("checks: failure"). */
  label?: string;
}

/** A row of a list. */
export interface ListItem {
  id: string;
  /** Short reference shown first (`SHOP-142`, `#57`). */
  ref?: string;
  title: string;
  /** Second line (assignee, branch, space…). */
  subtitle?: string;
  badges: Badge[];
  /** Right-aligned discreet text (a relative date). */
  meta?: string;
}

export interface DetailField {
  label: string;
  value: string;
  tone?: Tone;
}

/** A Markdown section of a detail (description, a comment…), rendered read-only. */
export interface DetailSection {
  id: string;
  title?: string;
  /** Under the title (author and date of a comment). */
  caption?: string;
  markdown: string;
}

export interface DetailView {
  ref?: string;
  title: string;
  url?: string;
  badges: Badge[];
  fields: DetailField[];
  sections: DetailSection[];
}

/** Relative date ("3 h ago") in the UI language, from seconds; `now` passed in for tests. */
export function ago(seconds: number, locale: string, now = Date.now() / 1000): string {
  const delta = Math.max(0, now - seconds);
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' });
  if (delta < 3600) return format.format(-Math.max(1, Math.round(delta / 60)), 'minute');
  if (delta < 86_400) return format.format(-Math.round(delta / 3600), 'hour');
  return format.format(-Math.round(delta / 86_400), 'day');
}

/** Seconds of an ISO date (Jira, Confluence; `+0200` offsets accepted), `null` if unreadable. */
export function isoSeconds(value: string | null | undefined): number | null {
  if (!value) return null;
  const time = Date.parse(value.replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
  return Number.isNaN(time) ? null : time / 1000;
}
