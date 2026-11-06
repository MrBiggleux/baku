// "Import settings from another IDE" (store/settingsImport.ts): the sources found on the
// machine (VS Code, Rider, Visual Studio) or a file chosen, on the left; on the right, one line
// per setting that would change, with its new value, all checked; Import applies those kept.
// The settings and commands without a counterpart in Baku are listed, folded, under the lines.
import { AnimatePresence, motion } from 'motion/react';
import { FileUp, Import, Loader2 } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { describeError, useT, type Translate } from '../../i18n';
import { KEYMAP_NAMES } from '../../lib/keymaps';
import {
  importItems,
  type ImportItemId,
  type SettingsImport,
} from '../../lib/import/settingsImport';
import { INDENT_LANGUAGE_NAMES } from '../../lib/textRules';
import { themeName } from '../../lib/themeName';
import { THEMES } from '../../lib/themes';
import { formatCombo, isMac, type Shortcut, type ShortcutId } from '../../lib/shortcuts';
import type { ImportSource } from '../../lib/types';
import { sourceKey, useSettingsImport } from '../../store/settingsImport';
import { Modal } from '../Modal';
import { IdeIcon } from './IdeIcon';
import '../../styles/settingsImport.css';

const themeLabel = (id: string | undefined) => {
  const theme = THEMES.find((info) => info.id === id);
  return theme ? themeName(theme) : null;
};

const onOff = (value: boolean | undefined, t: Translate) =>
  value ? t('imports.settings.on') : t('imports.settings.off');

/** Text of an indentation (global or one language's). */
function indentText(
  value: {
    insertSpaces?: boolean;
    tabSize?: number;
    indentSize?: number;
    trimTrailingWhitespace?: boolean;
    insertFinalNewline?: boolean;
    detect?: boolean;
  },
  t: Translate,
): string {
  const parts: string[] = [];
  const size = value.indentSize ?? value.tabSize;
  if (value.insertSpaces === false)
    parts.push(t('imports.settings.tabs', { size: size ?? '' }).trim());
  else if (size !== undefined || value.insertSpaces)
    parts.push(t('imports.settings.spaces', { size: size ?? '' }).trim());
  if (value.detect !== undefined)
    parts.push(value.detect ? t('imports.settings.detect') : t('imports.settings.noDetect'));
  if (value.trimTrailingWhitespace) parts.push(t('imports.settings.trim'));
  if (value.insertFinalNewline) parts.push(t('imports.settings.finalNewline'));
  return parts.join(' · ');
}

/** The new value of a line, as the window shows it. */
function valueText(id: ImportItemId, plan: SettingsImport, t: Translate): ReactNode {
  const v = plan.values;
  switch (id) {
    case 'theme': {
      const mode =
        v.theme === 'system'
          ? t('settings.modeSystem')
          : v.theme === 'light'
            ? t('settings.modeLight')
            : v.theme === 'dark'
              ? t('settings.modeDark')
              : null;
      return [mode, themeLabel(v.darkTheme), themeLabel(v.lightTheme)].filter(Boolean).join(' · ');
    }
    case 'textScale':
      return `${Math.round((v.textScale ?? 1) * 100)} %`;
    case 'codeFont':
      return v.codeFont === 'cascadia'
        ? 'Cascadia Code'
        : v.codeFont === 'jetbrains'
          ? 'JetBrains Mono'
          : v.codeFont === 'fira'
            ? 'Fira Code'
            : t('settings.codeFontSystem');
    case 'codeSize':
      return t('settings.codeSizeValue', { size: v.codeSize ?? 13 });
    case 'whitespace':
      return t(`editor.whitespace.modes.${v.whitespace ?? 'selection'}`);
    case 'invisibleCharacters':
      return onOff(v.invisibleCharacters, t);
    case 'indentGuides':
      return t(`editor.settings.guides.${v.indentGuides ?? 'plain'}`);
    case 'inlayHints':
      return t(`editor.settings.inlayHintModes.${v.inlayHints ?? ('on' as const)}`, {
        keys: isMac ? '⌃⌥' : `${t('ui.keys.ctrl')}+${t('ui.keys.alt')}`,
      });
    case 'rulers':
      return v.rulers?.length ? v.rulers.join(', ') : t('editor.settings.rulersPlaceholder');
    case 'minimap': {
      const m = v.minimap ?? {};
      const parts: string[] = [];
      if (m.enabled !== undefined) parts.push(onOff(m.enabled, t));
      if (m.side) parts.push(t(`groups.minimap.${m.side}`));
      if (m.size) parts.push(t(`imports.settings.minimapSizes.${m.size}`));
      return parts.join(' · ');
    }
    case 'indentation':
      return indentText(v.indentation ?? {}, t);
    case 'indentOverrides':
      return Object.entries(v.indentOverrides ?? {})
        .map(([language, value]) =>
          t('imports.settings.languageValue', {
            language: INDENT_LANGUAGE_NAMES[language as keyof typeof INDENT_LANGUAGE_NAMES],
            value: indentText(value ?? {}, t),
          }),
        )
        .join(' ; ');
    case 'formatOnSave':
      return onOff(v.formatOnSave, t);
    case 'fileNesting':
      return onOff(v.fileNesting, t);
    case 'gitBlameLine':
      return onOff(v.gitBlameLine, t);
    case 'restoreEditors':
      return onOff(v.restoreEditors, t);
    case 'keymap':
      return plan.keymap ? KEYMAP_NAMES[plan.keymap] : '';
    case 'bindings':
      return t('imports.settings.bindingsValue', { count: Object.keys(plan.bindings).length });
  }
}

/** Bindings of the plan, one per line, with their keys (shown under the "Shortcuts" line). */
function BindingList({ plan }: { plan: SettingsImport }) {
  const t = useT();
  const entries = Object.entries(plan.bindings) as [ShortcutId, Shortcut | null][];
  return (
    <ul className="import-bindings">
      {entries.map(([id, shortcut]) => (
        <li key={id}>
          <span>{t(`help.shortcutNames.${id}`)}</span>
          <span className="import-keys">
            {shortcut ? formatCombo(shortcut, t) : t('imports.settings.unbound')}
          </span>
        </li>
      ))}
    </ul>
  );
}

function SourceButton({
  source,
  selected,
  onSelect,
}: {
  source: ImportSource;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      className={`import-source${selected ? ' selected' : ''}`}
      onClick={onSelect}
    >
      <IdeIcon ide={source.ide} />
      <span className="import-source-text">
        <span className="import-source-name">{source.name}</span>
        <span className="import-source-detail faint">
          {t(`imports.settings.kinds.${source.ide}`)}
        </span>
      </span>
    </button>
  );
}

function Preview() {
  const t = useT();
  const plan = useSettingsImport((s) => s.plan);
  const chosen = useSettingsImport((s) => s.chosen);
  const loading = useSettingsImport((s) => s.loading);
  const error = useSettingsImport((s) => s.error);
  const ignoredId = useId();
  if (loading)
    return (
      <div className="import-empty">
        <Loader2 size={18} className="spin faint" aria-hidden />
        <span className="faint">{t('imports.settings.reading')}</span>
      </div>
    );
  if (error != null)
    return (
      <div className="import-empty">
        <p className="launch-warning" role="alert">
          {describeError(error, t)}
        </p>
      </div>
    );
  if (!plan) return null;
  const items = importItems(plan);
  if (!items.length)
    return (
      <div className="import-empty">
        <p className="faint">{t('imports.settings.nothing')}</p>
      </div>
    );
  return (
    <div className="import-preview">
      <p className="faint import-intro">{t('imports.settings.intro')}</p>
      <ul className="import-items" aria-label={t('imports.settings.changes')}>
        {/* React tip: `AnimatePresence` animates the lines in when another source is shown. */}
        <AnimatePresence initial={false}>
          {items.map((id, i) => (
            <motion.li
              key={`${plan.ide}-${id}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0, transition: { delay: i * 0.015 } }}
              exit={{ opacity: 0 }}
              className="import-item"
            >
              <label>
                <input
                  type="checkbox"
                  checked={chosen.has(id)}
                  onChange={(e) => useSettingsImport.getState().toggle(id, e.target.checked)}
                />
                <span className="import-item-name">{t(`imports.settings.items.${id}`)}</span>
                <span className="import-item-value">{valueText(id, plan, t)}</span>
              </label>
              {id === 'bindings' && chosen.has('bindings') && <BindingList plan={plan} />}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {plan.ignored.length > 0 && (
        <details className="import-ignored">
          <summary id={ignoredId}>
            {t('imports.settings.ignored', { count: plan.ignored.length })}
          </summary>
          <p className="faint">{t('imports.settings.ignoredHint')}</p>
          <ul aria-labelledby={ignoredId}>
            {plan.ignored.map((entry) => (
              <li key={entry}>
                <code>{entry}</code>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function ImportSettingsDialog() {
  const t = useT();
  const open = useSettingsImport((s) => s.open);
  const sources = useSettingsImport((s) => s.sources);
  const picked = useSettingsImport((s) => s.picked);
  const selected = useSettingsImport((s) => s.selected);
  const chosen = useSettingsImport((s) => s.chosen);
  const plan = useSettingsImport((s) => s.plan);
  const store = useSettingsImport.getState();
  const all = [...(picked ? [picked] : []), ...(sources ?? [])];
  return (
    <Modal
      open={open}
      onClose={store.hide}
      title={t('imports.settings.title')}
      icon={<Import size={16} />}
      width={820}
      resizable="settings-import"
      footer={
        <>
          <span className="faint import-footer-note">{t('imports.settings.footer')}</span>
          <span className="grow" />
          <button type="button" className="btn" onClick={store.hide}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!plan || !chosen.size}
            onClick={store.apply}
          >
            {t('imports.settings.apply', { count: chosen.size })}
          </button>
        </>
      }
    >
      <div className="import-layout">
        <div className="import-sources">
          <span className="field-label">{t('imports.settings.sources')}</span>
          <div
            role="listbox"
            aria-label={t('imports.settings.sources')}
            className="import-source-list"
          >
            {sources === null ? (
              <span className="faint import-looking">
                <Loader2 size={13} className="spin" aria-hidden /> {t('imports.settings.looking')}
              </span>
            ) : (
              all.map((source) => (
                <SourceButton
                  key={sourceKey(source)}
                  source={source}
                  selected={selected === sourceKey(source)}
                  onSelect={() => void store.select(source)}
                />
              ))
            )}
            {sources !== null && !all.length && (
              <p className="faint import-none">{t('imports.settings.noSource')}</p>
            )}
          </div>
          <button type="button" className="btn small" onClick={() => void store.pickFile()}>
            <FileUp size={14} aria-hidden /> {t('imports.settings.pick')}
          </button>
          <p className="faint import-pick-hint">{t('imports.settings.pickHint')}</p>
        </div>
        <div className="import-detail">
          <Preview />
        </div>
      </div>
    </Modal>
  );
}
