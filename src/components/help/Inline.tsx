// From Gitsune ae9906a `src/components/help/Inline.tsx`; differences: English comments.
import { parseInline, type HelpTopicId } from '../../help';

/** Text with `code`, **bold** and [links](#topic) to other topics of the help. */
export function Inline({ text, onLink }: { text: string; onLink: (topic: HelpTopicId) => void }) {
  return (
    <>
      {parseInline(text).map((part, i) => {
        switch (part.kind) {
          case 'code':
            return <code key={i}>{part.text}</code>;
          case 'bold':
            return <strong key={i}>{part.text}</strong>;
          case 'link':
            return (
              <button
                key={i}
                type="button"
                className="help-link"
                onClick={() => onLink(part.topic)}
              >
                {part.text}
              </button>
            );
          default:
            return part.text;
        }
      })}
    </>
  );
}
