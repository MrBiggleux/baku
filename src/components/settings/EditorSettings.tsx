// Settings › Editor (issue #63): hidden symbols (whitespace, invisible characters, indentation
// guides, rulers), indentation and save rules of every document, and their overrides per
// language. `.editorconfig` wins over all of them (src/editor/textRules.ts); "Format on save"
// (issue #50) moved here from the general section.
import { RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import {
  INDENT_GUIDES,
  INDENT_LANGUAGE_NAMES,
  INDENT_LANGUAGES,
  INDENT_SIZES,
  parseRulers,
  WHITESPACE_MODES,
  type IndentLanguage,
  type IndentOverride,
  type IndentSettings,
  type WhitespaceMode,
} from '../../lib/textRules';
import { INLAY_HINTS, useSettings, type InlayHints } from '../../store/settings';
import { isMac } from '../../lib/shortcuts';
import { Select, type SelectOption } from '../Select';
import { MinimapSettings } from './MinimapSettings';
import { Segmented, Setting, Switch } from '../ui';
import { GitSettings } from '../git/GitSettings';

const SIZE_OPTIONS = INDENT_SIZES.map((n) => ({ value: String(n), label: String(n) }));

/** Rulers typed as columns separated by commas, checked when the field is left. */
function RulersInput() {
  const t = useT();
  const rulers = useSettings((s) => s.rulers);
  const [error, setError] = useState(false);
  const text = rulers.join(', ');
  return (
    <span className="rulers-setting">
      <input
        key={text}
        className={`input rulers-input${error ? ' invalid' : ''}`}
        aria-label={t('editor.settings.rulers')}
        aria-invalid={error || undefined}
        aria-describedby={error ? 'rulers-error' : undefined}
        placeholder={t('editor.settings.rulersPlaceholder')}
        defaultValue={text}
        onBlur={(e) => {
          const parsed = parseRulers(e.target.value);
          setError(!parsed);
          if (parsed && parsed.join(',') !== rulers.join(','))
            useSettings.getState().set({ rulers: parsed });
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      {error && (
        <span id="rulers-error" className="rulers-error" role="alert">
          {t('editor.settings.rulersInvalid')}
        </span>
      )}
    </span>
  );
}

/** Indentation of a language: the global value (`''`) or its own. */
function OverrideRow({ language }: { language: IndentLanguage }) {
  const t = useT();
  const override = useSettings((s) => s.indentOverrides[language]);
  const global = useSettings((s) => s.indentation);
  const set = (patch: IndentOverride) => {
    const { indentOverrides } = useSettings.getState();
    const next: IndentOverride = { ...indentOverrides[language], ...patch };
    for (const key of Object.keys(next) as (keyof IndentOverride)[])
      if (next[key] === undefined) delete next[key];
    const all = { ...indentOverrides, [language]: next };
    if (!Object.keys(next).length) delete all[language];
    useSettings.getState().set({ indentOverrides: all });
  };
  const sizeOptions = (value: number): SelectOption<string>[] => [
    { value: '', label: t('editor.settings.inherit', { value }) },
    ...SIZE_OPTIONS,
  ];
  const flag = (value: boolean | undefined) => (value === undefined ? '' : value ? 'on' : 'off');
  const fromFlag = (value: string) => (value === '' ? undefined : value === 'on');
  const flagOptions = (value: boolean): SelectOption<string>[] => [
    {
      value: '',
      label: t('editor.settings.inherit', {
        value: t(value ? 'editor.settings.on' : 'editor.settings.off'),
      }),
    },
    { value: 'on', label: t('editor.settings.on') },
    { value: 'off', label: t('editor.settings.off') },
  ];
  return (
    <div className="indent-override">
      <Setting title={t('editor.settings.insertSpaces')}>
        <Select<string>
          className="settings-select"
          aria-label={t('editor.settings.insertSpaces')}
          value={override?.insertSpaces === undefined ? '' : override.insertSpaces ? 'on' : 'off'}
          options={[
            {
              value: '',
              label: t('editor.settings.inherit', {
                value: t(global.insertSpaces ? 'editor.settings.spaces' : 'editor.settings.tabs'),
              }),
            },
            { value: 'on', label: t('editor.settings.spaces') },
            { value: 'off', label: t('editor.settings.tabs') },
          ]}
          onChange={(v) => set({ insertSpaces: fromFlag(v) })}
        />
      </Setting>
      <Setting title={t('editor.settings.tabSize')}>
        <Select<string>
          className="settings-select"
          aria-label={t('editor.settings.tabSize')}
          value={override?.tabSize ? String(override.tabSize) : ''}
          options={sizeOptions(global.tabSize)}
          onChange={(v) => set({ tabSize: v ? Number(v) : undefined })}
        />
      </Setting>
      <Setting title={t('editor.settings.indentSize')}>
        <Select<string>
          className="settings-select"
          aria-label={t('editor.settings.indentSize')}
          value={override?.indentSize ? String(override.indentSize) : ''}
          options={sizeOptions(global.indentSize)}
          onChange={(v) => set({ indentSize: v ? Number(v) : undefined })}
        />
      </Setting>
      <Setting title={t('editor.settings.trimTrailingWhitespace')}>
        <Select<string>
          className="settings-select"
          aria-label={t('editor.settings.trimTrailingWhitespace')}
          value={flag(override?.trimTrailingWhitespace)}
          options={flagOptions(global.trimTrailingWhitespace)}
          onChange={(v) => set({ trimTrailingWhitespace: fromFlag(v) })}
        />
      </Setting>
      <Setting title={t('editor.settings.insertFinalNewline')}>
        <Select<string>
          className="settings-select"
          aria-label={t('editor.settings.insertFinalNewline')}
          value={flag(override?.insertFinalNewline)}
          options={flagOptions(global.insertFinalNewline)}
          onChange={(v) => set({ insertFinalNewline: fromFlag(v) })}
        />
      </Setting>
    </div>
  );
}

export function EditorSettings() {
  const t = useT();
  const whitespace = useSettings((s) => s.whitespace);
  const invisibleCharacters = useSettings((s) => s.invisibleCharacters);
  const indentGuides = useSettings((s) => s.indentGuides);
  const inlayHints = useSettings((s) => s.inlayHints);
  const codeLens = useSettings((s) => s.codeLens);
  // Monaco's own keys to show the hints while held: Ctrl+Alt, ⌃⌥ on macOS.
  const inlayKeys = isMac ? '⌃⌥' : `${t('ui.keys.ctrl')}+${t('ui.keys.alt')}`;
  const indentation = useSettings((s) => s.indentation);
  const overrides = useSettings((s) => s.indentOverrides);
  const formatOnSave = useSettings((s) => s.formatOnSave);
  const [language, setLanguage] = useState<IndentLanguage>('csharp');
  const setIndent = (patch: Partial<IndentSettings>) =>
    useSettings
      .getState()
      .set({ indentation: { ...useSettings.getState().indentation, ...patch } });
  // React tip: `useMemo` rebuilds the options only when the overrides or the language change.
  const languageOptions = useMemo(
    () =>
      INDENT_LANGUAGES.map((id) => ({
        value: id,
        label: INDENT_LANGUAGE_NAMES[id],
        hint: overrides[id] ? t('editor.settings.customised') : undefined,
      })),
    [overrides, t],
  );
  return (
    <div className="settings-section">
      <p className="section-desc">{t('editor.settings.desc')}</p>
      <h3>{t('editor.settings.symbols')}</h3>
      <Setting title={t('editor.settings.whitespace')} desc={t('editor.settings.whitespaceDesc')}>
        <Select<WhitespaceMode>
          className="settings-select"
          aria-label={t('editor.settings.whitespace')}
          value={whitespace}
          options={WHITESPACE_MODES.map((mode) => ({
            value: mode,
            label: t(`editor.whitespace.modes.${mode}`),
          }))}
          onChange={(mode) => useSettings.getState().set({ whitespace: mode })}
        />
      </Setting>
      <Setting
        title={t('editor.settings.invisibleCharacters')}
        desc={t('editor.settings.invisibleCharactersDesc')}
      >
        <Switch
          label={t('editor.settings.invisibleCharacters')}
          on={invisibleCharacters}
          onChange={(on) => useSettings.getState().set({ invisibleCharacters: on })}
        />
      </Setting>
      <Setting
        title={t('editor.settings.indentGuides')}
        desc={t('editor.settings.indentGuidesDesc')}
      >
        <Segmented
          aria-label={t('editor.settings.indentGuides')}
          value={indentGuides}
          options={INDENT_GUIDES.map((value) => ({
            value,
            label: t(`editor.settings.guides.${value}`),
          }))}
          onChange={(value) => useSettings.getState().set({ indentGuides: value })}
        />
      </Setting>
      <Setting title={t('editor.settings.rulers')} desc={t('editor.settings.rulersDesc')}>
        <RulersInput />
      </Setting>
      <Setting
        title={t('editor.settings.inlayHints')}
        desc={t('editor.settings.inlayHintsDesc', { keys: inlayKeys })}
      >
        <Segmented<InlayHints>
          aria-label={t('editor.settings.inlayHints')}
          value={inlayHints}
          options={INLAY_HINTS.map((value) => ({
            value,
            label: t(`editor.settings.inlayHintModes.${value}`, { keys: inlayKeys }),
          }))}
          onChange={(value) => useSettings.getState().set({ inlayHints: value })}
        />
      </Setting>
      <Setting title={t('editor.settings.codeLens')} desc={t('editor.settings.codeLensDesc')}>
        <Switch
          label={t('editor.settings.codeLens')}
          on={codeLens}
          onChange={(on) => useSettings.getState().set({ codeLens: on })}
        />
      </Setting>
      <MinimapSettings />

      <h3>{t('editor.settings.indentation')}</h3>
      <Setting
        title={t('editor.settings.insertSpaces')}
        desc={t('editor.settings.insertSpacesDesc')}
      >
        <Segmented
          aria-label={t('editor.settings.insertSpaces')}
          value={indentation.insertSpaces ? 'spaces' : 'tabs'}
          options={[
            { value: 'spaces', label: t('editor.settings.spaces') },
            { value: 'tabs', label: t('editor.settings.tabs') },
          ]}
          onChange={(value) => setIndent({ insertSpaces: value === 'spaces' })}
        />
      </Setting>
      <Setting title={t('editor.settings.tabSize')} desc={t('editor.settings.tabSizeDesc')}>
        <Select<string>
          className="settings-select"
          aria-label={t('editor.settings.tabSize')}
          value={String(indentation.tabSize)}
          options={SIZE_OPTIONS}
          onChange={(v) => setIndent({ tabSize: Number(v) })}
        />
      </Setting>
      <Setting title={t('editor.settings.indentSize')} desc={t('editor.settings.indentSizeDesc')}>
        <Select<string>
          className="settings-select"
          aria-label={t('editor.settings.indentSize')}
          value={String(indentation.indentSize)}
          options={SIZE_OPTIONS}
          onChange={(v) => setIndent({ indentSize: Number(v) })}
        />
      </Setting>
      <Setting title={t('editor.settings.detect')} desc={t('editor.settings.detectDesc')}>
        <Switch
          label={t('editor.settings.detect')}
          on={indentation.detect}
          onChange={(on) => setIndent({ detect: on })}
        />
      </Setting>

      <h3>{t('editor.settings.onSave')}</h3>
      <Setting
        title={t('editor.settings.trimTrailingWhitespace')}
        desc={t('editor.settings.trimTrailingWhitespaceDesc')}
      >
        <Switch
          label={t('editor.settings.trimTrailingWhitespace')}
          on={indentation.trimTrailingWhitespace}
          onChange={(on) => setIndent({ trimTrailingWhitespace: on })}
        />
      </Setting>
      <Setting
        title={t('editor.settings.insertFinalNewline')}
        desc={t('editor.settings.insertFinalNewlineDesc')}
      >
        <Switch
          label={t('editor.settings.insertFinalNewline')}
          on={indentation.insertFinalNewline}
          onChange={(on) => setIndent({ insertFinalNewline: on })}
        />
      </Setting>
      <Setting
        title={t('editor.settings.formatOnSave')}
        desc={t('editor.settings.formatOnSaveDesc')}
      >
        <Switch
          label={t('editor.settings.formatOnSave')}
          on={formatOnSave}
          onChange={(on) => useSettings.getState().set({ formatOnSave: on })}
        />
      </Setting>
      <GitSettings />

      <h3>{t('editor.settings.perLanguage')}</h3>
      <Setting title={t('editor.settings.language')} desc={t('editor.settings.languageDesc')}>
        <span className="indent-language">
          <Select<IndentLanguage>
            className="settings-select"
            aria-label={t('editor.settings.language')}
            value={language}
            options={languageOptions}
            onChange={setLanguage}
          />
          <button
            type="button"
            className="icon-btn"
            aria-label={t('editor.settings.resetLanguage', {
              language: INDENT_LANGUAGE_NAMES[language],
            })}
            data-tip={t('editor.settings.resetLanguage', {
              language: INDENT_LANGUAGE_NAMES[language],
            })}
            disabled={!overrides[language]}
            onClick={() => {
              const { [language]: _reset, ...rest } = useSettings.getState().indentOverrides;
              useSettings.getState().set({ indentOverrides: rest });
            }}
          >
            <RotateCcw size={14} />
          </button>
        </span>
      </Setting>
      <OverrideRow key={language} language={language} />
    </div>
  );
}
