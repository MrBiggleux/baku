// Stand-in for `elkjs/lib/elk.bundled.js` (vite.config.ts alias). Mermaid can lay diagrams out
// with ELK (`layout: elk`), but elkjs is EPL-2.0 and 1.6 MB: Baku does not ship it
// (docs/licenses.md). A diagram asking for it fails with this message, and the preview shows its
// source; the default layout (dagre) is always available.
export default class ELK {
  layout(): Promise<never> {
    return Promise.reject(
      new Error('the ELK layout is not available in Baku: remove `layout: elk` to draw it.'),
    );
  }
}
