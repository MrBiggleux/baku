// Inline `code` of the pattern guides and the advisor's texts (issue #97).
import { Fragment, type ReactNode } from 'react';

/** A text with `code` spans (backticks), as the guides write identifiers. */
export function withCode(text: string): ReactNode {
  // React tip: split with a capturing group keeps the separators at the odd indexes.
  return text
    .split(/`([^`]+)`/)
    .map((part, i) => (i % 2 ? <code key={i}>{part}</code> : <Fragment key={i}>{part}</Fragment>));
}
