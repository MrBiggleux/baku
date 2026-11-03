// Structure of a pattern (issue #55): its Mermaid diagram, with the names typed in the dialog,
// drawn by the Markdown preview's Mermaid module (lazy chunk, palette colours, strict security).
import { memo, useEffect, useRef, useState } from 'react';
import { useThemeKind } from '../../hooks/useTheme';
import { useT } from '../../i18n';
import { diagramTheme } from '../../markdown/diagramTheme';
import { Spinner } from '../ui';

/** Wait after the last key before drawing again (Mermaid takes tens of milliseconds). */
const DRAW_DELAY_MS = 250;

export const PatternDiagram = memo(function PatternDiagram({
  source,
  label,
}: {
  source: string;
  label: string;
}) {
  const t = useT();
  const dark = useThemeKind() === 'dark';
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'drawing' | 'drawn' | 'error'>('drawing');
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { drawDiagram } = await import('../../markdown/mermaid');
        const svg = await drawDiagram(source, diagramTheme(dark));
        if (cancelled || !host.current) return;
        // Mermaid's own output in strict mode (labels escaped by Mermaid itself).
        host.current.innerHTML = svg;
        setState('drawn');
      } catch {
        if (!cancelled) setState('error');
      }
    }, DRAW_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [source, dark]);
  if (!source) return null;
  return (
    <figure className="pattern-diagram" data-state={state}>
      <div ref={host} className="pattern-diagram-svg" role="img" aria-label={label} />
      {state === 'drawing' && (
        <span className="pattern-diagram-wait">
          <Spinner />
        </span>
      )}
      {state === 'error' && (
        <figcaption className="faint">
          {t('patterns.diagramError')}
          <pre className="pattern-code">{source}</pre>
        </figcaption>
      )}
    </figure>
  );
});
