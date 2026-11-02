// From Gitsune ae9906a `src/components/Select.tsx` (identical in Makeneko 08ae795 and Loginu
// d1cbe0a; Inkoi d5ddf2a only adds its own stylesheet import); differences: English comments.
import { Check, ChevronDown } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { edgeEnabled, filterSuggestions, nextEnabled, typeAhead } from '../lib/listbox';

/*
 * Drop-down lists of the application. Native <select> and <datalist> open a list drawn by the
 * system (WebView), outside the theme: they are replaced everywhere by these components (ESLint
 * rule in eslint.config.js). The list opens in a "portal" (directly in <body>) to go over the
 * windows and not be cut by a parent in `overflow: hidden`.
 */

/** An option: `label` is also used by the type-ahead search and the tooltip. */
export interface SelectOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  /** Secondary text, discreet, right of the label. */
  hint?: string;
  disabled?: boolean;
}

/** As in menus: `'-'` separates, a string starting with `#` is the title of a group. */
export type SelectItem<T extends string> = SelectOption<T> | '-' | `#${string}`;

export interface SelectProps<T extends string> {
  value: T;
  options: readonly SelectItem<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Classes added to the button (which already has `select`). */
  className?: string;
  style?: CSSProperties;
  /** Tooltip of the button; by default the label of the chosen option. */
  title?: string;
  /** Shown when `value` matches no option. */
  placeholder?: string;
  id?: string;
  'aria-label'?: string;
}

/** Maximum height of the open list (px); beyond, it scrolls. */
const MAX_HEIGHT = 320;
/** Delay (ms) after which the type-ahead search starts again from scratch. */
const TYPE_AHEAD_MS = 700;

/**
 * Themed drop-down list, replacing <select>. Keyboard: ↑/↓, Enter or Space open; ↑/↓, Home/End
 * move; Enter/Space choose; Escape closes; typing letters goes to the matching option (and
 * chooses it when the list is closed).
 *
 * React tip: the component is generic (`Select<'a' | 'b'>`); TypeScript infers `T` from the
 * options and checks that `onChange` receives that type, without an `as` conversion.
 */
export function Select<T extends string>({
  value,
  options,
  onChange,
  disabled,
  className,
  style,
  title,
  placeholder,
  id,
  'aria-label': ariaLabel,
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const listId = useId();

  // React tip: `useMemo` avoids computing these arrays again on every render (hover…).
  const enabled = useMemo(
    () => options.map((o) => typeof o === 'object' && !o.disabled),
    [options],
  );
  const labels = useMemo(
    () => options.map((o) => (typeof o === 'object' ? o.label : '')),
    [options],
  );
  const selected = options.findIndex((o) => typeof o === 'object' && o.value === value);
  const current = selected >= 0 ? (options[selected] as SelectOption<T>) : undefined;

  const close = useCallback(() => setOpen(false), []);
  const show = () => {
    setActive(selected >= 0 && enabled[selected] ? selected : edgeEnabled(enabled, 'first'));
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    if (typeof option !== 'object' || option.disabled) return;
    setOpen(false);
    if (option.value !== value) onChange(option.value);
  };

  // The active option stays visible when moved with the keyboard in a long list.
  useEffect(() => {
    if (!open || active < 0) return;
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const { key } = e;
    const now = Date.now();
    const typing = now - typed.current.at < TYPE_AHEAD_MS && typed.current.text !== '';
    // Letter (or space during a search): type-ahead search.
    if (key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && (key !== ' ' || typing)) {
      const text = (typing ? typed.current.text : '') + key;
      typed.current = { text, at: now };
      const found = typeAhead(labels, enabled, open ? active : selected, text);
      if (found >= 0) {
        if (open) setActive(found);
        else choose(found);
      }
      e.preventDefault();
      return;
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      if (!open) show();
      else {
        const step = key === 'ArrowDown' ? 1 : -1;
        const from = active < 0 && step === -1 ? options.length : active;
        setActive(nextEnabled(enabled, from, step));
      }
    } else if ((key === 'Home' || key === 'End') && open) {
      setActive(edgeEnabled(enabled, key === 'Home' ? 'first' : 'last'));
    } else if (key === 'Enter' || key === ' ') {
      if (!open) show();
      else if (active >= 0) choose(active);
      else close();
    } else if (key === 'Escape' && open) {
      // The window (Modal) ignores Escape while a `.menu` list is open.
      close();
    } else {
      if (key === 'Tab') close();
      return;
    }
    e.preventDefault();
  };

  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        className={`select select-trigger${open ? ' open' : ''}${className ? ` ${className}` : ''}`}
        style={style}
        title={title ?? current?.label}
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        data-own-escape={open || undefined}
        onClick={(e) => {
          // In a <label>, the click would be sent back to the button (second toggle): cancel it.
          e.preventDefault();
          if (open) close();
          else show();
        }}
        onKeyDown={onKeyDown}
        // Space activates a button on release: the key is already handled on keydown.
        onKeyUp={(e) => e.key === ' ' && e.preventDefault()}
      >
        {current?.icon && <span className="select-icon">{current.icon}</span>}
        <span className={`select-value${current ? '' : ' placeholder'}`}>
          {current?.label ?? placeholder ?? value}
        </span>
        <ChevronDown size={14} className="select-chevron" aria-hidden />
      </button>
      <ListPopover
        anchor={button}
        listRef={list}
        open={open}
        id={listId}
        layoutKey={options.length}
        onClose={close}
      >
        {options.map((option, i) => {
          if (option === '-') return <div key={i} className="menu-sep" role="separator" />;
          if (typeof option === 'string') {
            return (
              <div key={i} className="menu-title" role="presentation">
                {option.slice(1)}
              </div>
            );
          }
          return (
            <OptionRow
              key={i}
              id={`${listId}-${i}`}
              index={i}
              label={option.label}
              icon={option.icon}
              hint={option.hint}
              disabled={option.disabled}
              active={i === active}
              selected={i === selected}
              onHover={setActive}
              onPick={choose}
            />
          );
        })}
      </ListPopover>
    </>
  );
}

export interface ComboboxProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'list' | 'style'
> {
  value: string;
  /** On every keystroke, like an ordinary field, and when a suggestion is chosen. */
  onChange: (value: string) => void;
  suggestions: readonly string[];
  /** Suggestion chosen (click or Enter), after `onChange`. */
  onPick?: (value: string) => void;
  /** Maximum number of suggestions shown. */
  limit?: number;
  /** Style of the container (width…); `className` applies to the field. */
  style?: CSSProperties;
}

/**
 * Free text field with themed suggestions, replacing <input list> + <datalist>. The text stays
 * free; the list (filtered by the typed text) opens when typing, on click, with ↓ or the
 * chevron. ↑/↓ browse, Enter chooses the active suggestion, Escape closes.
 */
export function Combobox({
  value,
  onChange,
  suggestions,
  onPick,
  limit = 100,
  style,
  className,
  onKeyDown,
  onBlur,
  onClick,
  disabled,
  ...rest
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // True after a keystroke: the list follows the text. False when opened by a click or ↓: all
  // the suggestions, the current value marked.
  const [filtering, setFiltering] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();

  const items = useMemo(
    () => filterSuggestions(suggestions, filtering ? value : '', limit),
    [suggestions, filtering, value, limit],
  );
  const shown = open && items.length > 0;
  const enabled = useMemo(() => items.map(() => true), [items]);

  const close = useCallback(() => setOpen(false), []);
  const show = (fromTyping: boolean) => {
    setFiltering(fromTyping);
    setActive(fromTyping ? -1 : items.indexOf(value));
    setOpen(true);
  };
  const pick = (index: number) => {
    const item = items[index];
    if (item === undefined) return;
    setOpen(false);
    setFiltering(false);
    onChange(item);
    onPick?.(item);
  };

  useEffect(() => {
    if (!shown || active < 0) return;
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [shown, active]);

  const keyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const { key } = e;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return show(filtering);
      const step = key === 'ArrowDown' ? 1 : -1;
      setActive((i) => nextEnabled(enabled, i < 0 && step === -1 ? items.length : i, step));
      return;
    }
    if (shown && key === 'Enter' && active >= 0) {
      // The suggestion replaces the text; the form, if any, is not submitted.
      e.preventDefault();
      return pick(active);
    }
    if (shown && key === 'Escape') {
      e.preventDefault();
      return close();
    }
    if (key === 'Enter' || key === 'Tab') close();
    onKeyDown?.(e);
  };

  return (
    <div
      ref={box}
      className={`combobox${shown ? ' open' : ''}`}
      style={style}
      data-own-escape={shown || undefined}
    >
      <input
        {...rest}
        ref={input}
        className={`input${className ? ` ${className}` : ''}`}
        value={value}
        disabled={disabled}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={shown ? listId : undefined}
        aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        onChange={(e) => {
          onChange(e.target.value);
          show(true);
        }}
        onClick={(e) => {
          if (!open) show(false);
          onClick?.(e);
        }}
        onKeyDown={keyDown}
        onBlur={(e) => {
          close();
          onBlur?.(e);
        }}
      />
      {suggestions.length > 0 && !disabled && (
        <button
          type="button"
          className="combobox-toggle"
          tabIndex={-1}
          aria-hidden
          // The focus stays in the field (no `blur` that would validate the input).
          onMouseDown={(e) => {
            e.preventDefault();
            input.current?.focus();
            if (open) close();
            else show(false);
          }}
        >
          <ChevronDown size={14} />
        </button>
      )}
      <ListPopover
        anchor={box}
        listRef={list}
        open={shown}
        id={listId}
        layoutKey={items.length}
        onClose={close}
      >
        {items.map((item, i) => (
          <OptionRow
            key={item}
            id={`${listId}-${i}`}
            index={i}
            label={item}
            active={i === active}
            selected={item === value}
            onHover={setActive}
            onPick={pick}
          />
        ))}
      </ListPopover>
    </div>
  );
}

/** Option row. The mouse does not take the focus: it stays on the button or the field. */
function OptionRow({
  id,
  index,
  label,
  icon,
  hint,
  disabled,
  active,
  selected,
  onHover,
  onPick,
}: {
  id: string;
  index: number;
  label: string;
  icon?: ReactNode;
  hint?: string;
  disabled?: boolean;
  active: boolean;
  selected: boolean;
  onHover: (index: number) => void;
  onPick: (index: number) => void;
}) {
  return (
    <div
      id={id}
      role="option"
      data-index={index}
      aria-selected={selected}
      aria-disabled={disabled || undefined}
      className={`select-option${active ? ' active' : ''}${selected ? ' selected' : ''}`}
      title={label}
      onMouseEnter={() => !disabled && onHover(index)}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => !disabled && onPick(index)}
    >
      <Check size={14} className="select-option-check" aria-hidden />
      {icon && <span className="select-option-icon">{icon}</span>}
      <span className="select-option-label">{label}</span>
      {hint && <span className="select-option-hint">{hint}</span>}
    </div>
  );
}

interface Placement {
  left: number;
  top?: number;
  bottom?: number;
  minWidth: number;
  maxHeight: number;
  up: boolean;
}

/**
 * List open below (or, lacking space, above) `anchor`, at least as wide as it, kept in the
 * window and placed again on scroll or resize. A click elsewhere or the loss of the window focus
 * closes it.
 */
function ListPopover({
  anchor,
  listRef,
  open,
  id,
  layoutKey,
  onClose,
  children,
}: {
  anchor: RefObject<HTMLElement | null>;
  listRef: RefObject<HTMLDivElement | null>;
  open: boolean;
  id: string;
  /** Changes when the content changes size (number of options): the list is placed again. */
  layoutKey: number;
  onClose: () => void;
  children: ReactNode;
}) {
  const [place, setPlace] = useState<Placement | null>(null);

  useLayoutEffect(() => {
    // Placement measured before painting ("layout" effect): no visible jump.
    if (!open) return;
    const update = () => {
      const a = anchor.current;
      const panel = listRef.current;
      if (!a || !panel) return;
      const r = a.getBoundingClientRect();
      // Minimum width set before measuring: the height depends on it (line wrapping).
      panel.style.minWidth = `${r.width}px`;
      const height = panel.scrollHeight;
      const width = panel.offsetWidth;
      const below = window.innerHeight - r.bottom - 10;
      const above = r.top - 10;
      const up = below < Math.min(height, 180) && above > below;
      setPlace({
        left: Math.max(6, Math.min(r.left, window.innerWidth - width - 6)),
        top: up ? undefined : r.bottom + 4,
        bottom: up ? window.innerHeight - r.top + 4 : undefined,
        minWidth: r.width,
        maxHeight: Math.max(80, Math.min(MAX_HEIGHT, up ? above : below)),
        up,
      });
    };
    update();
    let frame = 0;
    const onScroll = (e: Event) => {
      if (listRef.current?.contains(e.target as Node)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    window.addEventListener('resize', update);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, layoutKey, anchor, listRef]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (anchor.current?.contains(target) || listRef.current?.contains(target)) return;
      onClose();
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('blur', onClose);
    };
  }, [open, anchor, listRef, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={listRef}
          id={id}
          role="listbox"
          className="menu select-popover"
          style={{
            left: place?.left ?? 0,
            top: place?.top,
            bottom: place?.bottom,
            minWidth: place?.minWidth,
            maxHeight: place?.maxHeight ?? MAX_HEIGHT,
            visibility: place ? 'visible' : 'hidden',
            transformOrigin: place?.up ? 'bottom left' : 'top left',
          }}
          initial={{ opacity: 0, scale: 0.97, y: place?.up ? 4 : -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.08 } }}
          transition={{ duration: 0.12, ease: [0.2, 0.8, 0.2, 1] }}
          onContextMenu={(e) => e.preventDefault()}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
