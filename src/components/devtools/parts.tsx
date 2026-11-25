// Pieces shared by the tools of the developer toolbox: a labelled text area that can show where
// an error is, a copy button, a status line, the hook that takes the input a tool is opened
// with.
import { Check, Copy, LocateFixed } from 'lucide-react';
import { useId, useState, type ReactNode, type RefObject } from 'react';
import { copyText } from './toolInput';
import { useT } from '../../i18n';

/** Copies a value; its label says what (screen readers), a tick says it worked. */
export function CopyButton({
  text,
  label,
  small = true,
}: {
  text: string;
  label?: string;
  small?: boolean;
}) {
  const t = useT();
  const [done, setDone] = useState(false);
  const name = label ?? t('devtools.copy');
  return (
    <button
      type="button"
      className={`btn ghost${small ? ' small' : ''} dt-copy`}
      aria-label={name}
      data-tip={name}
      disabled={!text}
      onClick={() => {
        void copyText(text, t('devtools.copied'));
        setDone(true);
        window.setTimeout(() => setDone(false), 1200);
      }}
    >
      {done ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
    </button>
  );
}

export function TextPane({
  label,
  value,
  onChange,
  readOnly,
  placeholder,
  areaRef,
  invalid,
  actions,
  mono = true,
  wrap = false,
}: {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  areaRef?: RefObject<HTMLTextAreaElement | null>;
  invalid?: boolean;
  actions?: ReactNode;
  mono?: boolean;
  wrap?: boolean;
}) {
  const id = useId();
  return (
    <div className="dt-pane">
      <div className="dt-pane-head">
        <label htmlFor={id} className="field-label">
          {label}
        </label>
        <span className="grow" />
        {actions}
      </div>
      <textarea
        id={id}
        ref={areaRef}
        className={`input dt-area${mono ? ' mono' : ''}${wrap ? ' wrap' : ''}`}
        value={value}
        readOnly={readOnly}
        aria-invalid={invalid}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => onChange?.(e.target.value)}
      />
    </div>
  );
}

/** The line under a tool: valid (with counts) or the error, with "Go to" when it has a place. */
export function Status({
  ok,
  children,
  onReveal,
}: {
  ok: boolean | null;
  children: ReactNode;
  onReveal?: () => void;
}) {
  const t = useT();
  return (
    <div
      className={`dt-status${ok === false ? ' error' : ok ? ' ok' : ''}`}
      role="status"
      aria-live="polite"
    >
      <span>{children}</span>
      {onReveal && (
        <button type="button" className="btn ghost small" onClick={onReveal}>
          <LocateFixed size={13} aria-hidden />
          {t('devtools.goTo')}
        </button>
      )}
    </div>
  );
}

/** A labelled value with its copy button (hash, GUID, timestamp, colour…). */
export function ValueRow({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const t = useT();
  return (
    <div className="dt-value">
      <span className="dt-value-label">{label}</span>
      <code className="dt-value-text" title={hint}>
        {value || '—'}
      </code>
      <CopyButton text={value} label={t('devtools.copyNamed', { name: label })} />
    </div>
  );
}
