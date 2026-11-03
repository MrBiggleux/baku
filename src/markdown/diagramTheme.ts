// Colours of the Mermaid diagrams from the palette: the Markdown preview's (enhance.ts) and the
// pattern templates' (components/templates/PatternDiagram.tsx, issue #55). A module of its own:
// shared by two lazy chunks, it is all that goes to the common one.
import type { DiagramTheme } from './mermaid';

/** Colours of the diagrams from the palette applied on `<html>` (hooks/useTheme.ts). */
export function diagramTheme(dark: boolean): DiagramTheme {
  const style = getComputedStyle(document.documentElement);
  const v = (name: string) => style.getPropertyValue(name).trim();
  const text = v('--text');
  return {
    dark,
    fontFamily: v('--font-ui') || 'sans-serif',
    variables: {
      background: v('--editor-bg'),
      textColor: text,
      titleColor: text,
      lineColor: v('--text-muted'),
      primaryColor: v('--bg-elev-2'),
      primaryTextColor: text,
      primaryBorderColor: v('--accent'),
      secondaryColor: v('--bg-elev'),
      secondaryTextColor: text,
      secondaryBorderColor: v('--border-strong'),
      tertiaryColor: v('--bg-hover'),
      tertiaryTextColor: text,
      tertiaryBorderColor: v('--border-strong'),
      mainBkg: v('--bg-elev-2'),
      nodeBorder: v('--accent'),
      nodeTextColor: text,
      clusterBkg: v('--bg-elev'),
      clusterBorder: v('--border-strong'),
      edgeLabelBackground: v('--editor-bg'),
      noteBkgColor: v('--bg-elev'),
      noteTextColor: text,
      noteBorderColor: v('--border-strong'),
      actorBkg: v('--bg-elev-2'),
      actorBorder: v('--accent'),
      actorTextColor: text,
      actorLineColor: v('--text-muted'),
      signalColor: text,
      signalTextColor: text,
      labelBoxBkgColor: v('--bg-elev'),
      labelBoxBorderColor: v('--border-strong'),
      labelTextColor: text,
      loopTextColor: text,
      activationBkgColor: v('--bg-hover'),
      activationBorderColor: v('--border-strong'),
      sequenceNumberColor: v('--on-accent'),
    },
  };
}
