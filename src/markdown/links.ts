// Links and images of a Markdown preview: what a click does, where an image comes from. Pure,
// tested; the preview (MarkdownPreview.tsx) acts on the result.
import { attachedFolderOf, attachedRoot } from '../lib/locations';

export type LinkTarget =
  /** `#anchor`: scroll the preview to the heading or the footnote. */
  | { kind: 'anchor'; id: string }
  /** Web or mail address: opened by the system (`backend.openUrl`). */
  | { kind: 'external'; url: string }
  /** File of the workspace (relative to its root, `/` separators): opened in the editor. */
  | { kind: 'file'; path: string; anchor?: string }
  /** Nothing to do (empty, `javascript:`, outside the workspace…). */
  | { kind: 'none' };

const EXTERNAL = /^(https?:|mailto:)/i;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Workspace path of `href` relative to the document `docPath` (`/`-rooted hrefs are relative to
 * the workspace root, as on GitHub); `null` when it leaves the workspace. In an attached folder
 * (`@<id>/…`, lib/locations.ts), the folder is the root: links never leave it.
 */
export function resolvePath(docPath: string, href: string): string | null {
  const folder = attachedFolderOf(docPath);
  const base = folder ? [attachedRoot(folder.id)] : [];
  const parts = href.startsWith('/') ? [...base] : docPath.split('/').slice(0, -1);
  for (const part of href.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (parts.length <= base.length) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.length > base.length ? parts.join('/') : null;
}

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** What a click on a link of the document `docPath` does. */
export function linkTarget(docPath: string, href: string | null): LinkTarget {
  const value = href?.trim() ?? '';
  if (!value) return { kind: 'none' };
  if (value.startsWith('#'))
    return value.length > 1 ? { kind: 'anchor', id: decode(value.slice(1)) } : { kind: 'none' };
  if (EXTERNAL.test(value)) return { kind: 'external', url: value };
  if (SCHEME.test(value) || value.startsWith('//')) return { kind: 'none' };
  const hash = value.indexOf('#');
  const file = (hash < 0 ? value : value.slice(0, hash)).replace(/\?.*$/, '');
  const path = resolvePath(docPath, decode(file));
  if (!path) return { kind: 'none' };
  const anchor = hash >= 0 ? decode(value.slice(hash + 1)) : '';
  return anchor ? { kind: 'file', path, anchor } : { kind: 'file', path };
}

export type ImageSource =
  /** Web image or embedded data: shown as is. */
  | { kind: 'url'; url: string }
  /** Image of the workspace. */
  | { kind: 'file'; path: string }
  | { kind: 'none' };

/** Where the image `src` of the document `docPath` comes from. */
export function imageSource(docPath: string, src: string | null): ImageSource {
  const value = src?.trim() ?? '';
  if (!value) return { kind: 'none' };
  if (/^https:/i.test(value) || /^data:image\//i.test(value)) return { kind: 'url', url: value };
  if (SCHEME.test(value) || value.startsWith('//')) return { kind: 'none' };
  const path = resolvePath(docPath, decode(value.replace(/[?#].*$/, '')));
  return path ? { kind: 'file', path } : { kind: 'none' };
}
