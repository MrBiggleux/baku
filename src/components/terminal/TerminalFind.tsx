// Find bar of the terminal panel (issue #73): searches the active terminal's buffer with
// `@xterm/addon-search` (the match is selected and scrolled into view). Enter: next match,
// Shift+Enter: previous, Escape: back to the terminal. Loaded with the xterm.js chunk.
import { ArrowDown, ArrowUp, CaseSensitive, Regex, X } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import { useTerminals } from '../../store/terminal';
import { endFind, findIn } from './sessions';

export default function TerminalFind({ entryKey }: { entryKey: string }) {
  const t = useT();
  const [text, setText] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [regex, setRegex] = useState(false);
  const [missing, setMissing] = useState(false);
  const options = { caseSensitive, regex };
  const find = (backwards = false, incremental = false) => {
    if (!text) return setMissing(false);
    let found = false;
    try {
      found = findIn(entryKey, text, { ...options, incremental }, backwards);
    } catch {
      // An unfinished regular expression while typing.
    }
    setMissing(!found);
  };
  const close = () => {
    useTerminals.getState().setFinding(false);
    endFind(entryKey);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') find(e.shiftKey);
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const toggle = (on: boolean, label: string, icon: React.ReactNode, set: (v: boolean) => void) => (
    <button
      type="button"
      className={`icon-btn small${on ? ' active' : ''}`}
      aria-label={label}
      aria-pressed={on}
      data-tip={label}
      onClick={() => set(!on)}
    >
      {icon}
    </button>
  );
  return (
    <div className="terminal-find" role="search" data-own-escape>
      <input
        className={`input${missing ? ' invalid' : ''}`}
        value={text}
        autoFocus
        placeholder={t('terminal.findPlaceholder')}
        aria-label={t('terminal.find')}
        aria-invalid={missing || undefined}
        onChange={(e) => {
          setText(e.target.value);
          if (!e.target.value) setMissing(false);
        }}
        onKeyUp={(e) => {
          // As the user types: the match from the current one (incremental).
          if (e.key.length === 1 || e.key === 'Backspace') find(false, true);
        }}
        onKeyDown={onKeyDown}
      />
      {missing && <span className="terminal-find-none">{t('terminal.findNone')}</span>}
      {toggle(
        caseSensitive,
        t('terminal.matchCase'),
        <CaseSensitive size={14} />,
        setCaseSensitive,
      )}
      {toggle(regex, t('terminal.regex'), <Regex size={14} />, setRegex)}
      <button
        type="button"
        className="icon-btn small"
        aria-label={t('terminal.findPrevious')}
        data-tip={t('terminal.findPrevious')}
        onClick={() => find(true)}
      >
        <ArrowUp size={14} />
      </button>
      <button
        type="button"
        className="icon-btn small"
        aria-label={t('terminal.findNext')}
        data-tip={t('terminal.findNext')}
        onClick={() => find()}
      >
        <ArrowDown size={14} />
      </button>
      <button
        type="button"
        className="icon-btn small"
        aria-label={t('terminal.findClose')}
        data-tip={t('terminal.findClose')}
        onClick={close}
      >
        <X size={14} />
      </button>
    </div>
  );
}
