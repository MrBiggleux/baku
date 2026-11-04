// Bracket pairs and semantic tokens (issue #41). Monaco reports every change of the semantic
// tokens (from a language server, or cleared) as a token change of the whole document, and its
// bracket pair tree treats a token change as an edit of those lines: each semantic tokens
// round re-parsed every bracket of the file, about 90 ms on the 50 000-line benchmark file,
// several times a second while typing. Semantic tokens only change colours, never whether a
// bracket is in a string or a comment, so the bracket pairs of a model skip those changes
// (lexical token changes, from the TextMate worker, still reach them).
//
// This reaches into Monaco's text model (its `tokenization` and `bracketPairs` parts), checked
// by the editor benchmark on each Monaco update: an internal rename only brings the cost back.
import type { monaco } from './monaco';

interface ModelParts {
  tokenization: Record<string, unknown>;
  bracketPairs: { handleDidChangeTokens?: (event: unknown) => void };
}

const SEMANTIC_SETTERS = ['setSemanticTokens', 'setPartialSemanticTokens'];

/** Keeps the bracket pairs of `model` from re-parsing the file for semantic token changes. */
export function ignoreSemanticTokenChanges(model: monaco.editor.ITextModel) {
  const { tokenization, bracketPairs } = model as unknown as ModelParts;
  const handle = bracketPairs?.handleDidChangeTokens;
  if (!tokenization || typeof handle !== 'function') return;
  let semantic = 0;
  for (const name of SEMANTIC_SETTERS) {
    const setter = tokenization[name];
    if (typeof setter !== 'function') continue;
    tokenization[name] = (...args: unknown[]) => {
      semantic++;
      try {
        return setter.apply(tokenization, args);
      } finally {
        semantic--;
      }
    };
  }
  bracketPairs.handleDidChangeTokens = (event) => {
    if (!semantic) handle.call(bracketPairs, event);
  };
}
