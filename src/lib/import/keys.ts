// Key combinations written by other IDEs, read as Baku's strokes (lib/shortcuts.ts):
//
// - VS Code `keybindings.json`: `ctrl+shift+p`, `ctrl+k ctrl+c` (a chord), `cmd+[` on macOS;
// - Visual Studio `.vssettings`: `Ctrl+Shift+L`, `Ctrl+E, Ctrl+D`, `Alt+Up Arrow`;
// - JetBrains keymaps: `control shift L`, `meta alt OPEN_BRACKET`, `shift F6`.
//
// `mac`: the file comes from macOS, where ⌘ is Baku's `mod` and Control its own `ctrl`;
// elsewhere Control is `mod`, and the Windows / Super key cannot be bound (`null`).
// Pure functions, tested in keys.test.ts.
import type { Combo, Stroke } from '../shortcuts';

/** Symbol keys recorded by their physical key, as Baku's own bindings (keymaps.ts). */
const SYMBOL_CODES: Record<string, string> = {
  '`': 'Backquote',
  '-': 'Minus',
  '=': 'Equal',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '\\': 'Backslash',
  ';': 'Semicolon',
  "'": 'Quote',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
};

/** Named keys of the three formats → `KeyboardEvent.key` (lower case names). */
const NAMED: Record<string, string> = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  uparrow: 'ArrowUp',
  downarrow: 'ArrowDown',
  leftarrow: 'ArrowLeft',
  rightarrow: 'ArrowRight',
  enter: 'Enter',
  return: 'Enter',
  escape: 'Escape',
  esc: 'Escape',
  tab: 'Tab',
  space: 'Space',
  backspace: 'Backspace',
  bkspce: 'Backspace',
  back_space: 'Backspace',
  delete: 'Delete',
  del: 'Delete',
  insert: 'Insert',
  ins: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  pgup: 'PageUp',
  pgdn: 'PageDown',
  page_up: 'PageUp',
  page_down: 'PageDown',
  pause: 'Pause',
  break: 'Pause',
  // JetBrains names of the symbol keys.
  back_quote: '`',
  minus: '-',
  equals: '=',
  open_bracket: '[',
  close_bracket: ']',
  back_slash: '\\',
  semicolon: ';',
  quote: "'",
  comma: ',',
  period: '.',
  slash: '/',
  // VS Code names of the numeric keypad and the OEM keys are not bound.
};

/** A key name of any of the formats → a stroke without modifiers (`null`: not bindable). */
function keyStroke(name: string): Stroke | null {
  const raw = name.trim();
  if (!raw) return null;
  if (raw.length === 1) {
    if (/[a-z]/i.test(raw)) return { key: raw.toUpperCase() };
    if (/\d/.test(raw)) return { key: raw, code: `Digit${raw}` };
    if (raw in SYMBOL_CODES) return { key: raw, code: SYMBOL_CODES[raw] };
    return null;
  }
  const lower = raw.toLowerCase().replace(/\s+/g, '');
  if (/^f([1-9]|1[0-9])$/.test(lower)) return { key: lower.toUpperCase() };
  const named = NAMED[lower] ?? NAMED[raw.toLowerCase()];
  if (!named) return null;
  if (named in SYMBOL_CODES) return { key: named, code: SYMBOL_CODES[named] };
  return { key: named };
}

/** Modifiers of one stroke, by their names in lower case. */
function withModifiers(modifiers: readonly string[], key: Stroke, mac: boolean): Stroke | null {
  const stroke: Stroke = { ...key };
  for (const m of modifiers) {
    switch (m) {
      case 'ctrl':
      case 'control':
        if (mac) stroke.ctrl = true;
        else stroke.mod = true;
        break;
      case 'cmd':
      case 'meta':
      case 'win':
      case 'super':
        // The Windows / Super key is the system's.
        if (!mac) return null;
        stroke.mod = true;
        break;
      case 'shift':
        stroke.shift = true;
        break;
      case 'alt':
      case 'option':
      case 'opt':
        stroke.alt = true;
        break;
      default:
        return null;
    }
  }
  return stroke;
}

/** Two strokes at most (Baku's chords); `null` when one of them cannot be bound. */
function comboOf(strokes: (Stroke | null)[]): Combo | null {
  if (!strokes.length || strokes.length > 2 || strokes.some((s) => !s)) return null;
  const [first, second] = strokes as Stroke[];
  return second ? { ...first, chord: second } : first;
}

/** VS Code: `ctrl+shift+p`, `ctrl+k ctrl+c`. */
export function parseVscodeKey(text: string, mac: boolean): Combo | null {
  const strokes = text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => {
      // `ctrl++` is Control and the plus key: the last `+` is the key then.
      const pieces = part.endsWith('++') ? [...part.slice(0, -2).split('+'), '+'] : part.split('+');
      const key = keyStroke(pieces.pop() ?? '');
      return key
        ? withModifiers(
            pieces.map((p) => p.toLowerCase()),
            key,
            mac,
          )
        : null;
    });
  return comboOf(strokes);
}

/** Visual Studio: `Ctrl+Shift+L`, `Ctrl+E, Ctrl+D`, `Shift+Alt+Up Arrow`. */
export function parseVisualStudioKey(text: string, mac = false): Combo | null {
  const strokes = text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const pieces = part.endsWith('++') ? [...part.slice(0, -2).split('+'), '+'] : part.split('+');
      const key = keyStroke(pieces.pop() ?? '');
      return key
        ? withModifiers(
            pieces.map((p) => p.trim().toLowerCase()),
            key,
            mac,
          )
        : null;
    });
  return comboOf(strokes);
}

/** JetBrains: `control shift L` (one stroke; the chord is the second keystroke attribute). */
export function parseJetBrainsStroke(text: string, mac: boolean): Stroke | null {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const key = keyStroke(words.pop() ?? '');
  return key
    ? withModifiers(
        words.map((w) => w.toLowerCase()),
        key,
        mac,
      )
    : null;
}

export function parseJetBrainsKey(first: string, second: string | undefined, mac: boolean) {
  return comboOf(
    second
      ? [parseJetBrainsStroke(first, mac), parseJetBrainsStroke(second, mac)]
      : [parseJetBrainsStroke(first, mac)],
  );
}
