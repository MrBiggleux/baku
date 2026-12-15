// Monaco theme built at runtime from the CSS variables of the active palette (ADR 0002):
// `--syn-*` for the tokens (scopes.ts), `--editor-*` for the editor chrome, and the surfaces
// of the palette for Monaco's own widgets (find, hovers, menus). Pure, tested; the facade
// (index.ts) defines it in Monaco when the theme changes.
import type { editor } from 'monaco-editor/editor/editor.api.js';
import { TOKEN_STYLES } from './scopes';
import { semanticRules } from './semantic';

/** Reads a CSS variable of the palette (`--syn-keyword` → `#b69cff`). */
export type ReadVariable = (name: string) => string;

/**
 * A CSS colour as Monaco wants it: `#rrggbb` or `#rrggbbaa` (`#rgb`, `rgb()` and `rgba()`
 * converted); `alpha` (0–1) replaces the opacity. Empty when the value is not a colour.
 */
export function toHex(value: string, alpha?: number): string {
  const v = value.trim().toLowerCase();
  let rgb: number[] | undefined;
  let a = 1;
  const hex = /^#([0-9a-f]{3,8})$/.exec(v)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
    rgb = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
    if (full.length === 8) a = parseInt(full.slice(6, 8), 16) / 255;
  } else {
    const fn = /^rgba?\(([^)]+)\)$/.exec(v)?.[1];
    if (fn) {
      const parts = fn.split(/[\s,/]+/).filter(Boolean);
      rgb = parts.slice(0, 3).map((p) => Math.round(Number(p)));
      if (parts[3] !== undefined)
        a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : Number(parts[3]);
    }
  }
  if (!rgb || rgb.some((n) => Number.isNaN(n))) return '';
  const opacity = alpha ?? a;
  const byte = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${rgb.map(byte).join('')}${opacity < 1 ? byte(opacity * 255) : ''}`;
}

export type ThemeBase = 'vs' | 'vs-dark' | 'hc-black' | 'hc-light';

/** Monaco theme of the palette whose variables `read` returns. */
export function buildTheme(read: ReadVariable, base: ThemeBase): editor.IStandaloneThemeData {
  const color = (name: string, alpha?: number) => toHex(read(name), alpha);
  const colors: Record<string, string> = {};
  const set = (key: string, value: string) => {
    if (value) colors[key] = value;
  };

  const text = color('--text');
  const editorBg = color('--editor-bg');
  set('editor.background', editorBg);
  set('editor.foreground', text);
  set('editor.lineHighlightBackground', color('--editor-line-highlight'));
  set('editor.lineHighlightBorder', color('--editor-line-highlight'));
  set('editor.selectionBackground', color('--editor-selection'));
  set('editor.inactiveSelectionBackground', color('--editor-selection', 0.6));
  set('editor.selectionHighlightBackground', color('--editor-selection', 0.45));
  set('editor.wordHighlightBackground', color('--editor-selection', 0.45));
  set('editor.wordHighlightStrongBackground', color('--editor-selection', 0.65));
  set('editor.findMatchBackground', color('--highlight', 0.45));
  set('editor.findMatchHighlightBackground', color('--highlight', 0.22));
  set('editor.findMatchBorder', color('--highlight'));
  set('editorGutter.background', color('--editor-gutter'));
  set('editorLineNumber.foreground', color('--editor-line-number'));
  set('editorLineNumber.activeForeground', color('--text-muted'));
  // Inlay hints (parameter names, inferred types): discreet, on a faint chip of the palette.
  set('editorInlayHint.foreground', color('--text-faint'));
  set('editorInlayHint.background', color('--editor-selection', 0.22));
  set('editorInlayHint.typeForeground', color('--text-faint'));
  set('editorInlayHint.parameterForeground', color('--text-faint'));
  set('editorCursor.foreground', color('--editor-cursor'));
  // Hidden symbols (issue #63): whitespace, guides, rulers, invisible characters.
  set('editorWhitespace.foreground', color('--editor-whitespace'));
  set('editorIndentGuide.background1', color('--editor-indent-guide'));
  set('editorIndentGuide.activeBackground1', color('--editor-indent-guide-active'));
  set('editorUnicodeHighlight.border', color('--editor-invisible'));
  set('editorUnicodeHighlight.background', color('--editor-invisible', 0.15));
  set('editorBracketMatch.background', color('--editor-bracket-match'));
  set('editorBracketMatch.border', color('--editor-bracket-match'));
  set('editorRuler.foreground', color('--editor-whitespace'));
  set('editorStickyScroll.background', editorBg);
  set('editorStickyScroll.shadow', color('--border-strong'));
  set('editorStickyScrollHover.background', color('--editor-line-highlight'));
  set('minimap.background', editorBg);
  set('editorOverviewRuler.border', color('--border'));
  // Diffs (comparison tab, local history, previews): the palette's success and error colours,
  // as the app's `--diff-*` (themes.css), instead of Monaco's saturated defaults.
  set('diffEditor.insertedLineBackground', color('--ok', 0.13));
  set('diffEditor.removedLineBackground', color('--error', 0.13));
  set('diffEditor.insertedTextBackground', color('--ok', 0.3));
  set('diffEditor.removedTextBackground', color('--error', 0.3));
  set('diffEditorGutter.insertedLineBackground', color('--ok', 0.22));
  set('diffEditorGutter.removedLineBackground', color('--error', 0.22));
  set('diffEditorOverview.insertedForeground', color('--ok', 0.6));
  set('diffEditorOverview.removedForeground', color('--error', 0.6));
  set('diffEditor.diagonalFill', color('--border', 0.7));
  set('diffEditor.unchangedRegionBackground', color('--bg-elev'));
  set('diffEditor.unchangedRegionForeground', color('--text-muted'));
  set('diffEditor.unchangedCodeBackground', color('--editor-line-highlight', 0.5));
  set('diffEditor.move.border', color('--info', 0.6));
  set('editorError.foreground', color('--error'));
  set('editorWarning.foreground', color('--warn'));
  set('editorInfo.foreground', color('--info'));
  set('editorLink.activeForeground', color('--syn-path'));
  set('scrollbarSlider.background', color('--text-faint', 0.25));
  set('scrollbarSlider.hoverBackground', color('--text-faint', 0.4));
  set('scrollbarSlider.activeBackground', color('--text-faint', 0.55));
  set('scrollbar.shadow', color('--border-strong', 0.5));
  // Bracket pairs: colours of the syntax, distinct in every palette.
  [
    '--syn-keyword',
    '--syn-function',
    '--syn-string',
    '--syn-tag',
    '--syn-type',
    '--syn-number',
  ].forEach((name, i) => {
    set(`editorBracketHighlight.foreground${i + 1}`, color(name));
    // Coloured indentation guides: each pair's guide in its brackets' colour.
    set(`editorBracketPairGuide.background${i + 1}`, color(name, 0.45));
    set(`editorBracketPairGuide.activeBackground${i + 1}`, color(name));
  });
  // Monaco's widgets (find, hovers, context menu, go to line).
  set('focusBorder', color('--accent'));
  set('editorWidget.background', color('--bg-elev'));
  set('editorWidget.foreground', text);
  set('editorWidget.border', color('--border-strong'));
  set('editorHoverWidget.background', color('--bg-elev'));
  set('editorHoverWidget.border', color('--border-strong'));
  set('widget.shadow', color('--scrim'));
  set('input.background', color('--bg-elev-2'));
  set('input.foreground', text);
  set('input.border', color('--border'));
  set('inputOption.activeBorder', color('--accent'));
  set('inputOption.activeBackground', color('--accent', 0.25));
  set('menu.background', color('--bg-elev'));
  set('menu.foreground', text);
  set('menu.selectionBackground', color('--bg-hover'));
  set('menu.selectionForeground', text);
  set('menu.separatorBackground', color('--border'));
  set('quickInput.background', color('--bg-elev'));
  set('quickInput.foreground', text);
  set('list.hoverBackground', color('--bg-hover'));
  set('list.activeSelectionBackground', color('--accent', 0.3));
  set('list.activeSelectionForeground', text);
  set('list.highlightForeground', color('--accent'));
  set('editor.foldBackground', color('--editor-selection', 0.25));
  // Peek views of the language servers (references, definition preview).
  set('peekView.border', color('--accent'));
  set('peekViewTitle.background', color('--bg-elev-2'));
  set('peekViewTitleLabel.foreground', text);
  set('peekViewTitleDescription.foreground', color('--text-muted'));
  set('peekViewEditor.background', color('--bg-elev'));
  set('peekViewEditorGutter.background', color('--bg-elev'));
  set('peekViewResult.background', color('--bg-elev'));
  set('peekViewResult.selectionBackground', color('--accent', 0.3));
  set('peekViewEditor.matchHighlightBackground', color('--highlight', 0.35));
  set('peekViewResult.matchHighlightBackground', color('--highlight', 0.35));

  const rules: editor.ITokenThemeRule[] = [{ token: '', foreground: text.slice(1, 7) }];
  for (const [token, style] of Object.entries(TOKEN_STYLES)) {
    const foreground = color(`--syn-${style.color}`).slice(1, 7);
    if (foreground) rules.push({ token, foreground, fontStyle: style.fontStyle });
  }
  // Modifiers of the semantic tokens (semantic.ts): declarations, read-only symbols.
  for (const rule of semanticRules((type) => TOKEN_STYLES[type].color)) {
    const foreground = color(`--syn-${rule.color}`).slice(1, 7);
    if (foreground) rules.push({ token: rule.token, foreground, fontStyle: rule.fontStyle });
  }
  return { base, inherit: false, rules, colors };
}
