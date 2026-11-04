// Text format items of the status bar (issue #63): indentation ("Spaces: 4", "Tab size: 4"),
// encoding and line ends (LF / CRLF) of the shown document. A click (or Enter) opens a menu that
// changes the document: indentation used, detected or converted, line ends, save with encoding.
// The editor facade does the work through its port (store/editors.ts): no Monaco here.
import { Check } from 'lucide-react';
import { memo, type MouseEvent } from 'react';
import { useT, type Translate } from '../../i18n';
import { openMenuAbove, type MenuItem } from '../../lib/contextMenu';
import { ENCODINGS, ENCODING_NAMES, INDENT_SIZES } from '../../lib/textRules';
import {
  getTextFormatPort,
  useTextFormat,
  type TextFormatStatus as Status,
} from '../../store/editors';
import { toggleWhitespace, useSettings } from '../../store/settings';
import { useSettingsDialog } from '../../store/settingsDialog';
import { notify } from '../../store/toasts';

const checked = (on: boolean) => (on ? <Check size={14} aria-hidden /> : undefined);

/** Opens a menu above the item; from the keyboard (no pointer), on its first entry. */
const open = (e: MouseEvent<HTMLButtonElement>, items: MenuItem[]) =>
  openMenuAbove(e.currentTarget, items, e.detail === 0);

function indentMenu(s: Status, t: Translate): MenuItem[] {
  const port = getTextFormatPort();
  if (!port) return [];
  const sizes = (spaces: boolean): MenuItem[] =>
    INDENT_SIZES.map((size) => ({
      label: String(size),
      icon: checked(s.insertSpaces === spaces && (spaces ? s.indentSize : s.tabSize) === size),
      onClick: () => port.indentUsing(s.tabId, s.path, spaces, size),
    }));
  return [
    `#${t('editor.indent.title')}`,
    { label: t('editor.indent.useSpaces'), children: sizes(true) },
    { label: t('editor.indent.useTabs'), children: sizes(false) },
    {
      label: t('editor.indent.detect'),
      onClick: () => port.detectIndentation(s.tabId, s.path),
    },
    '-',
    {
      label: t('editor.indent.toSpaces'),
      disabled: s.readOnly,
      onClick: () => port.convertIndentation(s.tabId, s.path, true),
    },
    {
      label: t('editor.indent.toTabs'),
      disabled: s.readOnly,
      onClick: () => port.convertIndentation(s.tabId, s.path, false),
    },
    '-',
    // Hidden symbols, toggled from the status bar too.
    {
      label: t('editor.whitespace.toggle'),
      icon: checked(useSettings.getState().whitespace === 'all'),
      shortcut: 'toggleWhitespace',
      onClick: toggleWhitespace,
    },
    {
      label: t('editor.whitespace.toggleInvisible'),
      icon: checked(useSettings.getState().invisibleCharacters),
      onClick: () =>
        useSettings
          .getState()
          .set({ invisibleCharacters: !useSettings.getState().invisibleCharacters }),
    },
    {
      label: t('editor.indent.settings'),
      onClick: () => useSettingsDialog.getState().show('editor'),
    },
  ];
}

function eolMenu(s: Status, t: Translate): MenuItem[] {
  const port = getTextFormatPort();
  if (!port) return [];
  return [
    `#${t('editor.eol.title')}`,
    ...(['lf', 'crlf'] as const).map((eol) => ({
      label: t(`editor.eol.${eol}`),
      icon: checked(s.eol === eol),
      disabled: s.readOnly,
      onClick: () => port.setEol(s.tabId, s.path, eol),
    })),
  ];
}

function encodingMenu(s: Status, t: Translate): MenuItem[] {
  const port = getTextFormatPort();
  if (!port) return [];
  return [
    `#${t('editor.encoding.saveWith')}`,
    ...ENCODINGS.map((encoding) => ({
      label: ENCODING_NAMES[encoding],
      icon: checked(s.encoding === encoding),
      disabled: s.readOnly,
      onClick: () =>
        void port.saveWithEncoding(s.tabId, s.path, encoding).catch((error: unknown) => {
          notify.error(t('editor.encoding.failed'), error);
        }),
    })),
  ];
}

/** The items of the document shown in the tab's editor (nothing without one). */
export const TextFormatStatus = memo(function TextFormatStatus({
  tabId,
  active,
}: {
  tabId: string;
  active: string | null;
}) {
  const t = useT();
  // React tip: a narrow selector; this tab's record changes only when its format does.
  const s = useTextFormat((state) => state.tabs[tabId]);
  if (!s || s.path !== active) return null;
  const size = s.insertSpaces ? s.indentSize : s.tabSize;
  const source = t(`editor.indent.sources.${s.source}`);
  return (
    <>
      <button
        type="button"
        className="status-item status-button"
        data-tip={`${t('editor.indent.tip')}\n${source}`}
        aria-haspopup="menu"
        onClick={(e) => open(e, indentMenu(s, t))}
      >
        {t(s.insertSpaces ? 'editor.indent.spaces' : 'editor.indent.tabs', { size })}
      </button>
      <button
        type="button"
        className="status-item status-button"
        data-tip={
          s.saveEncoding
            ? `${t('editor.encoding.tip')}\n${t('editor.encoding.fromConfig', { encoding: ENCODING_NAMES[s.saveEncoding] })}`
            : t('editor.encoding.tip')
        }
        aria-haspopup="menu"
        onClick={(e) => open(e, encodingMenu(s, t))}
      >
        {ENCODING_NAMES[s.encoding]}
      </button>
      <button
        type="button"
        className="status-item status-button"
        data-tip={
          s.eolFromConfig && s.eolFromConfig !== s.eol
            ? `${t('editor.eol.tip')}\n${t('editor.eol.fromConfig', { eol: s.eolFromConfig.toUpperCase() })}`
            : t('editor.eol.tip')
        }
        aria-haspopup="menu"
        onClick={(e) => open(e, eolMenu(s, t))}
      >
        {s.eol.toUpperCase()}
      </button>
    </>
  );
});
