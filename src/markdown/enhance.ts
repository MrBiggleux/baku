// Enhancements of new preview blocks, after they are shown: code highlighted with the editor's
// TextMate grammars (through the editor facade), Mermaid diagrams (lazy chunk), images of the
// workspace (read in base64, issue #74), and the links of the plugins' patterns (Jira keys,
// GitHub references, issue #74). All asynchronous and in small steps: typing never waits.
import type { CodeToken } from '../editor';
import { backend } from '../lib/backend';
import { onDisk } from '../lib/locations';
import type { DiagramTheme } from './mermaid';
// The palette colours of the diagrams, also used by the pattern templates' diagrams (#55).
export { diagramTheme } from './diagramTheme';
import { findTextLinks, verifyTexts } from '../plugins/textLinks';
import { imageSource } from './links';

/** Lets the browser paint and handle input between two pieces of work. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Cancellation of a pass of enhancements (the document changed, the preview closed). */
export interface Pass {
  cancelled: boolean;
}

/** The editor's `highlightCode` (src/editor/index.ts), passed in by the editor area. */
export type Highlighter = (code: string, fence: string) => Promise<CodeToken[][] | null>;

/**
 * Highlights the code blocks of the preview `root` that are not yet (new blocks, or blocks a
 * cancelled pass did not reach).
 */
export async function highlightBlocks(root: Element, highlight: Highlighter, pass: Pass) {
  for (const pre of root.querySelectorAll<HTMLElement>(
    'pre.md-code[data-lang]:not([data-highlighted])',
  )) {
    const code = pre.firstElementChild;
    if (!code || pass.cancelled) return;
    const lines = await highlight(code.textContent ?? '', pre.dataset.lang ?? '').catch(() => null);
    if (pass.cancelled) return;
    pre.dataset.highlighted = 'true';
    if (!lines) continue;
    const fragment = document.createDocumentFragment();
    lines.forEach((line, i) => {
      if (i) fragment.append('\n');
      for (const token of line) {
        if (!token.type) {
          fragment.append(token.text);
          continue;
        }
        const span = document.createElement('span');
        span.className = `tok-${token.type}`;
        span.textContent = token.text;
        fragment.append(span);
      }
    });
    code.replaceChildren(fragment);
    await breathe();
  }
}

/** Drawn diagrams by theme and source: re-rendering a block never redraws its diagram. */
const drawn = new Map<string, string>();
const MAX_DRAWN = 64;

/** Asks to draw every diagram of the preview again (the theme changed). */
export function resetDiagrams(root: Element) {
  for (const diagram of root.querySelectorAll<HTMLElement>('.md-mermaid[data-state]'))
    delete diagram.dataset.state;
}

/**
 * Draws the Mermaid diagrams of the preview `root` not drawn yet. Mermaid is loaded on the
 * first diagram only. On an error, the message and the source are shown.
 */
export async function drawDiagrams(
  root: Element,
  theme: DiagramTheme,
  pass: Pass,
  errorTitle: string,
) {
  const diagrams = [...root.querySelectorAll<HTMLElement>('.md-mermaid:not([data-state])')];
  if (!diagrams.length) return;
  const { drawDiagram } = await import('./mermaid');
  const themeKey = JSON.stringify(theme);
  for (const diagram of diagrams) {
    if (pass.cancelled) return;
    diagram.dataset.source ??= diagram.querySelector('code')?.textContent ?? '';
    const source = diagram.dataset.source;
    const key = `${themeKey}\n${source}`;
    try {
      let svg = drawn.get(key);
      if (svg === undefined) {
        svg = await drawDiagram(source, theme);
        if (drawn.size >= MAX_DRAWN) drawn.delete(drawn.keys().next().value!);
        drawn.set(key, svg);
      }
      if (pass.cancelled) return;
      // Mermaid's own output in strict mode (labels sanitised by Mermaid itself).
      diagram.innerHTML = svg;
      diagram.dataset.state = 'drawn';
      diagram.setAttribute('role', 'img');
      diagram.setAttribute('aria-label', source.split('\n')[0] ?? '');
    } catch (error) {
      if (pass.cancelled) return;
      const message = document.createElement('p');
      message.className = 'md-mermaid-error';
      message.setAttribute('role', 'alert');
      const title = document.createElement('strong');
      title.textContent = errorTitle;
      message.append(title, '\n', error instanceof Error ? error.message : String(error));
      const pre = document.createElement('pre');
      pre.className = 'md-mermaid-source';
      const code = document.createElement('code');
      code.textContent = source;
      pre.append(code);
      diagram.dataset.state = 'error';
      diagram.removeAttribute('role');
      diagram.removeAttribute('aria-label');
      diagram.replaceChildren(message, pre);
    }
    await breathe();
  }
}

/** Texts of the image placeholder, translated by the preview. */
export type ImageLabel = (path: string) => string;

function placeholder(img: HTMLImageElement, path: string, label: ImageLabel) {
  const box = document.createElement('span');
  box.className = 'md-image-placeholder';
  box.setAttribute('role', 'img');
  const alt = img.getAttribute('alt') ?? '';
  box.setAttribute('aria-label', alt || label(path));
  box.title = label(path);
  const code = document.createElement('code');
  code.textContent = path;
  box.append(alt ? `${alt} · ` : '', code);
  img.replaceWith(box);
}

/** Media type of a workspace image shown by the preview, `null` for any other file. */
export function imageMime(path: string): string | null {
  const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase() ?? '';
  const types: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    bmp: 'image/bmp',
    ico: 'image/x-icon',
    svg: 'image/svg+xml',
  };
  return types[extension] ?? null;
}

/** Images of the workspace read lately, by `root\npath` (a block drawn again reads none). */
const images = new Map<string, { at: number; src: string }>();
const IMAGE_TTL = 30_000;
const MAX_IMAGES = 48;

async function workspaceImage(root: string, path: string, mime: string): Promise<string> {
  const key = `${root}\n${path}`;
  const hit = images.get(key);
  if (hit && Date.now() - hit.at < IMAGE_TTL) return hit.src;
  const src = `data:${mime};base64,${await backend.readBase64(...onDisk(root, path))}`;
  if (images.size >= MAX_IMAGES) images.delete(images.keys().next().value!);
  images.set(key, { at: Date.now(), src });
  return src;
}

/** Texts of a web image not loaded yet: what the button does, from the host of the image. */
export type RemoteLabel = (host: string) => string;

/** A web image waiting for a click: loading it tells its server that the document is read. */
function remoteButton(img: HTMLImageElement, url: string, label: RemoteLabel) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'md-image-placeholder md-image-remote';
  button.dataset.mdRemote = url;
  button.dataset.mdAlt = img.getAttribute('alt') ?? '';
  const text = label(new URL(url).host);
  button.textContent = button.dataset.mdAlt ? `${button.dataset.mdAlt} · ${text}` : text;
  img.replaceWith(button);
}

/** Loads the web images of a document that wait for a click. */
export function loadRemoteImages(preview: Element) {
  for (const button of preview.querySelectorAll<HTMLElement>('[data-md-remote]')) {
    const img = document.createElement('img');
    img.alt = button.dataset.mdAlt ?? '';
    img.loading = 'lazy';
    img.src = button.dataset.mdRemote!;
    button.replaceWith(img);
  }
}

/**
 * Shows the images: web images (`https:`) once allowed (`remote` null: at once; otherwise a
 * button in their place), embedded data as is, image files of the workspace
 * read in base64 (8 MB at most, issue #74; `img` never runs the scripts of an SVG); anything else
 * gets a placeholder.
 */
export async function showImages(
  preview: Element,
  root: string,
  docPath: string,
  label: ImageLabel,
  remote: RemoteLabel | null,
  pass: Pass,
) {
  for (const img of preview.querySelectorAll<HTMLImageElement>('img[data-md-src]')) {
    if (pass.cancelled) return;
    const raw = img.dataset.mdSrc ?? '';
    delete img.dataset.mdSrc;
    img.loading = 'lazy';
    const source = imageSource(docPath, raw);
    const mime = source.kind === 'file' ? imageMime(source.path) : null;
    if (source.kind === 'url' && remote && /^https:/i.test(source.url)) {
      if (URL.canParse(source.url)) remoteButton(img, source.url, remote);
      else placeholder(img, raw, label);
    } else if (source.kind === 'url') img.src = source.url;
    else if (source.kind === 'file' && mime) {
      try {
        const src = await workspaceImage(root, source.path, mime);
        if (pass.cancelled) return;
        img.src = src;
      } catch {
        if (pass.cancelled) return;
        placeholder(img, source.path, label);
      }
    } else placeholder(img, source.kind === 'file' ? source.path : raw, label);
  }
}

/** Where the plugins' links never go: existing links, code, diagrams. */
const NO_LINKS = 'a, code, pre, kbd, .md-mermaid, .md-image-placeholder';

/**
 * Links what the plugins' patterns match in the text of the preview (issue #74): Jira keys,
 * GitHub references, Confluence pages, once their plugin confirmed them. A link carries its
 * target in `data-plugin-link`; the preview opens it (`openTextLink`).
 */
export async function linkPluginMatches(
  root: Element,
  title: (match: string) => string,
  pass: Pass,
) {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest(NO_LINKS) || !node.nodeValue?.trim()
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  for (let node = walker.nextNode(); node && nodes.length < 4000; node = walker.nextNode())
    nodes.push(node as Text);
  if (!nodes.length) return;
  await verifyTexts(nodes.map((n) => n.data));
  if (pass.cancelled) return;
  for (const node of nodes) {
    const links = findTextLinks(node.data);
    if (!links.length || !node.isConnected) continue;
    const fragment = document.createDocumentFragment();
    let at = 0;
    for (const link of links) {
      if (link.start < at) continue;
      fragment.append(node.data.slice(at, link.start));
      const a = document.createElement('a');
      const match = node.data.slice(link.start, link.end);
      a.href = '#';
      a.className = 'md-plugin-link';
      a.dataset.pluginLink = link.target;
      a.title = title(match);
      a.textContent = match;
      fragment.append(a);
      at = link.end;
    }
    fragment.append(node.data.slice(at));
    node.replaceWith(fragment);
  }
}
