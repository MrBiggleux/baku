// A list of `.gitignore`-style patterns edited as text, one per line (issue #72): the
// exclusions of Settings › Languages and files, and the AI exclusions of Settings › AI. Saved
// when the field loses the focus (not on each key: the engine re-reads its rules then).
import { useId, useState } from 'react';
import { patternLines } from '../../lib/globs';

export function PatternList({
  label,
  help,
  value,
  onChange,
  placeholder,
  disabled,
}: {
  label: string;
  help?: string;
  value: readonly string[];
  onChange: (patterns: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(value.join('\n'));
  const [shown, setShown] = useState(value);
  // React tip: the saved list may change elsewhere (the file on disk): the field follows it,
  // adjusted during the render (no effect), unless it holds the same patterns already.
  if (shown !== value) {
    setShown(value);
    if (patternLines(text).join('\n') !== value.join('\n')) setText(value.join('\n'));
  }
  const commit = () => {
    const patterns = patternLines(text);
    if (patterns.join('\n') !== value.join('\n')) onChange(patterns);
  };
  return (
    <div className="pattern-list">
      <label htmlFor={id} className="pattern-list-label">
        {label}
      </label>
      <textarea
        id={id}
        className="textarea pattern-list-text"
        value={text}
        rows={Math.min(8, Math.max(3, text.split('\n').length + 1))}
        placeholder={placeholder}
        spellCheck={false}
        disabled={disabled}
        aria-describedby={help ? `${id}-help` : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
      />
      {help && (
        <p id={`${id}-help`} className="pattern-list-help">
          {help}
        </p>
      )}
    </div>
  );
}
