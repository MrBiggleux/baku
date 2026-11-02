// Mermaid diagrams of the Markdown preview (MIT). This module is only imported dynamically,
// when a document contains a ```mermaid block: Mermaid and its diagrams (each one its own lazy
// chunk) never weigh on the editor otherwise.
import mermaid from 'mermaid';

/** Colours and font of the diagrams, read from the CSS variables of the palette. */
export interface DiagramTheme {
  dark: boolean;
  fontFamily: string;
  variables: Record<string, string>;
}

let configured = '';
let counter = 0;
let queue: Promise<unknown> = Promise.resolve();

/**
 * Draws a diagram; resolves with its SVG, rejects with Mermaid's error (syntax…). Diagrams are
 * drawn one at a time (Mermaid keeps global state while drawing).
 */
export function drawDiagram(source: string, theme: DiagramTheme): Promise<string> {
  const run = async () => {
    const key = JSON.stringify(theme);
    if (key !== configured) {
      mermaid.initialize({
        startOnLoad: false,
        // Labels are text only: no HTML, no click handlers, no scripts in a document.
        securityLevel: 'strict',
        theme: 'base',
        // Mermaid 12 lays flowcharts out with ELK by default, which Baku does not ship
        // (elkStub.ts): the classic dagre layout instead.
        layout: 'dagre',
        darkMode: theme.dark,
        fontFamily: theme.fontFamily,
        themeVariables: { ...theme.variables, darkMode: theme.dark, fontFamily: theme.fontFamily },
        // An error is shown by the preview (with the source), never drawn into the page.
        suppressErrorRendering: true,
      });
      configured = key;
    }
    const id = `baku-mermaid-${++counter}`;
    try {
      const { svg } = await mermaid.render(id, source);
      return svg;
    } finally {
      // Temporary elements of the drawing, left behind after an error.
      document.getElementById(id)?.remove();
      document.getElementById(`d${id}`)?.remove();
    }
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}
