// An AI answer drawn from its Markdown (lib/ai/markdown.ts): React elements only, never HTML
// from the model's text. Code blocks can be copied; links open in the browser (https only).
import { Copy } from 'lucide-react';
import { memo, useMemo, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { blocks, type Inline } from '../../lib/ai/markdown';
import { backend } from '../../lib/backend';
import { notify } from '../../store/toasts';

function Runs({ runs }: { runs: Inline[] }) {
  return (
    <>
      {runs.map((run, i): ReactNode => {
        switch (run.kind) {
          case 'text':
            return run.text;
          case 'code':
            return <code key={i}>{run.text}</code>;
          case 'strong':
            return <strong key={i}>{run.text}</strong>;
          case 'em':
            return <em key={i}>{run.text}</em>;
          case 'link':
            return /^https:\/\//.test(run.url) ? (
              <a
                key={i}
                href={run.url}
                onClick={(e) => {
                  e.preventDefault();
                  void backend.openUrl(run.url);
                }}
              >
                {run.text}
              </a>
            ) : (
              run.text
            );
        }
      })}
    </>
  );
}

export const ChatMarkdown = memo(function ChatMarkdown({ text }: { text: string }) {
  const t = useT();
  // React tip: parsed again only when the text changes (each streamed word).
  const parsed = useMemo(() => blocks(text), [text]);
  return (
    <div className="ai-markdown">
      {parsed.map((block, i) => {
        switch (block.kind) {
          case 'paragraph':
            return (
              <p key={i}>
                <Runs runs={block.inline} />
              </p>
            );
          case 'heading':
            return (
              <p key={i} className="ai-heading">
                <Runs runs={block.inline} />
              </p>
            );
          case 'quote':
            return (
              <blockquote key={i}>
                <Runs runs={block.inline} />
              </blockquote>
            );
          case 'list': {
            const List = block.ordered ? 'ol' : 'ul';
            return (
              <List key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>
                    <Runs runs={item} />
                  </li>
                ))}
              </List>
            );
          }
          case 'code':
            return (
              <div key={i} className="ai-code">
                <button
                  type="button"
                  className="icon-btn small ai-code-copy"
                  aria-label={t('ai.panel.copyCode')}
                  data-tip={t('ai.panel.copyCode')}
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(block.code)
                      .then(() => notify.flash(t('ai.panel.copied')))
                  }
                >
                  <Copy size={12} />
                </button>
                <pre>
                  <code>{block.code}</code>
                </pre>
              </div>
            );
        }
      })}
    </div>
  );
});
