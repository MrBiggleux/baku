/** Version of the application (package.json), injected by Vite (vite.config.ts). */
declare const __APP_VERSION__: string;

// Plugins of markdown-it without type declarations (src/markdown/render.ts).
declare module 'markdown-it-footnote' {
  import type { MarkdownIt } from 'markdown-it';
  const footnote: (md: MarkdownIt) => void;
  export default footnote;
}
declare module 'markdown-it-emoji' {
  import type { MarkdownIt } from 'markdown-it';
  /** Every GitHub shortcode (`:rocket:`) and the classic smileys. */
  export const full: (md: MarkdownIt) => void;
}
