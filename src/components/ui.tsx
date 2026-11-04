// From Gitsune ae9906a `src/components/ui.tsx` (generic controls only: no `Avatar`, `Modal` is in
// Modal.tsx) and Makeneko 08ae795 (`Keys`); differences: English comments, `Segmented` is a radio
// group moved with the arrow keys, `Switch` can carry a visible label, `Keys` follows the active
// shortcut preset.
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useT } from '../i18n';
import {
  comboKeys,
  comboOf,
  comboStrokes,
  isMac,
  useShortcutBindings,
  type Combo,
  type ShortcutId,
} from '../lib/shortcuts';

/** On/off switch (`role="switch"`): named by `label`, or by the `<label>` around it. */
export function Switch({
  on,
  onChange,
  label,
  disabled,
  id,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label?: string;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={`switch${on ? ' on' : ''}`}
      onClick={() => onChange(!on)}
    />
  );
}

interface SegmentedProps<T extends string> {
  value: T;
  options: readonly { value: T; label: ReactNode; title?: string }[];
  onChange: (value: T) => void;
  'aria-label'?: string;
}

/**
 * Segmented control: a few exclusive choices side by side. Keyboard: a radio group (Tab enters
 * on the chosen option, ←/→ choose the previous or next one).
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  'aria-label': ariaLabel,
}: SegmentedProps<T>) {
  const group = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const index = options.findIndex((o) => o.value === value);
    const next = (index + step + options.length) % options.length;
    onChange(options[next].value);
    group.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
  };
  return (
    <div
      ref={group}
      className="segmented"
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
    >
      {options.map((o) => {
        const checked = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={checked}
            // React tip: a "roving tabindex": only the chosen option is in the Tab order.
            tabIndex={checked ? 0 : -1}
            data-tip={o.title}
            className={checked ? 'active' : ''}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Row of a settings page: title and description on the left, the control on the right. */
export function Setting({
  title,
  desc,
  children,
}: {
  title: string;
  desc?: string;
  children: ReactNode;
}) {
  return (
    <div className="setting">
      <div>
        <div>{title}</div>
        {desc && <div className="desc">{desc}</div>}
      </div>
      {children}
    </div>
  );
}

/** Form field with label and help. */
export function Field({
  label,
  help,
  children,
}: {
  label: string;
  help?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {help && <span className="field-help">{help}</span>}
    </label>
  );
}

/** Rotating spinner (stopped, but still shown, when animations are off). */
export function Spinner({ size = 14 }: { size?: number }) {
  const t = useT();
  return (
    <span
      className="spinner"
      role="status"
      style={{ width: size, height: size }}
      aria-label={t('ui.loading')}
    />
  );
}

/** Empty state of a view or a list. */
export function Empty({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <div className="empty-title">{title}</div>
      {children && <div className="empty-body">{children}</div>}
    </div>
  );
}

export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="kbd">{children}</kbd>;

/**
 * Keys of a named shortcut, as on the keyboard of the system (⇧⌘P or Ctrl+Maj+P), following the
 * active preset; nothing when the shortcut is unbound.
 */
export function Keys({ id }: { id: ShortcutId }) {
  const overrides = useShortcutBindings((s) => s.overrides);
  const combo = comboOf(id, isMac, overrides);
  return combo ? <ComboKeys combo={combo} /> : null;
}

/** Keys of a combination; the two strokes of a chord separated by a comma (Ctrl+K, Ctrl+C). */
export function ComboKeys({ combo }: { combo: Combo }) {
  const t = useT();
  return (
    <span className="keys">
      {comboStrokes(combo).map((stroke, s) => (
        <span key={s} className="keys-stroke">
          {s > 0 && (isMac ? ' ' : ', ')}
          {comboKeys(stroke, t).map((key, i) => (
            <span key={i}>
              {i > 0 && !isMac && '+'}
              <Kbd>{key}</Kbd>
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}
