// DOM side of the Markdown preview: sanitising (DOMPurify, already shipped with Monaco) and the
// block-by-block update of the preview. A block whose key did not change is kept as is (with
// its highlighted code or its drawn diagram), only its line numbers move; new blocks are
// sanitised in one batch, except those carrying raw HTML of the author, sanitised one by one so
// that an unbalanced tag cannot swallow the blocks after it.
import DOMPurify from 'dompurify';
import type { MarkdownBlock } from './render';

/**
 * What a document may not contain, besides what DOMPurify always removes (scripts, event
 * handlers, `javascript:` links): styles (nothing can cover the window or change its colours),
 * forms and their controls, frames and embedded objects.
 */
const PURIFY = {
  FORBID_TAGS: [
    'style',
    'form',
    'button',
    'textarea',
    'select',
    'option',
    'iframe',
    'frame',
    'frameset',
    'object',
    'embed',
    'link',
    'meta',
    'base',
    'dialog',
    'template',
  ],
  FORBID_ATTR: ['style', 'autofocus'],
  RETURN_DOM_FRAGMENT: true as const,
};

/** State of a block element of the preview: its key and its first line. */
const blocks = new WeakMap<Element, { key: string; line: number }>();

// `null`: DOMPurify could not parse the block; nothing of it is shown.
const sanitize = (html: string): DocumentFragment =>
  DOMPurify.sanitize(html, PURIFY) ?? document.createDocumentFragment();

/**
 * Images are not loaded by the sanitised HTML itself: their address moves to `data-md-src`
 * before the elements reach the page (still inert), and the preview resolves it (workspace
 * file, web image, placeholder).
 */
function holdImages(root: ParentNode) {
  for (const img of root.querySelectorAll('img')) {
    img.dataset.mdSrc = img.getAttribute('src') ?? '';
    img.removeAttribute('src');
    img.removeAttribute('srcset');
  }
}

/** Shifts the line numbers of a kept block (lines added or removed above it). */
function shiftLines(element: Element, delta: number) {
  if (!delta) return;
  for (const el of element.querySelectorAll<HTMLElement>('[data-line]'))
    el.dataset.line = String(Number(el.dataset.line) + delta);
}

/** A wrapper `div.md-block` around a sanitised fragment. */
function wrap(fragment: DocumentFragment): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'md-block';
  holdImages(fragment);
  wrapper.append(fragment);
  return wrapper;
}

/**
 * Updates `root` to show `next`: kept blocks are reused, others built. Returns the new block
 * elements, to be enhanced (code highlighting, diagrams, images).
 */
export function patchBlocks(root: HTMLElement, next: readonly MarkdownBlock[]): HTMLElement[] {
  const pool = new Map<string, HTMLElement[]>();
  for (const el of Array.from(root.children) as HTMLElement[]) {
    const state = blocks.get(el);
    if (!state) {
      el.remove();
      continue;
    }
    const list = pool.get(state.key);
    if (list) list.push(el);
    else pool.set(state.key, [el]);
  }

  const elements: HTMLElement[] = new Array(next.length);
  const fresh: number[] = [];
  next.forEach((block, i) => {
    const kept = pool.get(block.key)?.shift();
    if (kept) {
      shiftLines(kept, block.line - blocks.get(kept)!.line);
      blocks.set(kept, { key: block.key, line: block.line });
      elements[i] = kept;
    } else fresh.push(i);
  });

  // Blocks without raw HTML: balanced markup made by markdown-it, sanitised in one call.
  const safe = fresh.filter((i) => !next[i].raw);
  if (safe.length) {
    const fragment = sanitize(
      safe.map((i) => `<div class="md-block">${next[i].html}</div>`).join(''),
    );
    holdImages(fragment);
    const wrappers = Array.from(fragment.children) as HTMLElement[];
    if (wrappers.length === safe.length) safe.forEach((i, j) => (elements[i] = wrappers[j]));
    else for (const i of safe) elements[i] = wrap(sanitize(next[i].html));
  }
  for (const i of fresh) {
    elements[i] ??= wrap(sanitize(next[i].html));
    blocks.set(elements[i], { key: next[i].key, line: next[i].line });
  }

  for (const list of pool.values()) for (const el of list) el.remove();
  let cursor = root.firstElementChild;
  for (const el of elements) {
    if (el === cursor) cursor = cursor.nextElementSibling;
    else root.insertBefore(el, cursor);
  }
  return fresh.map((i) => elements[i]);
}
