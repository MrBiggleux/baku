// Settings window. Structure and appearance section from Gitsune ae9906a
// `src/components/dialogs/SettingsDialog.tsx`; differences: English comments, IDE sections
// (general with workspace tabs, appearance, accessibility from Makeneko 08ae795, about), theme
// previews showing code colours (`--syn-*`) instead of a commit graph, keymap section (issue #28,
// KeymapSettings.tsx), editor section (issue #63, EditorSettings.tsx).
import { AnimatePresence, motion } from 'motion/react';
import {
  Accessibility,
  Check,
  Code2,
  FileCog,
  Info,
  Keyboard,
  Monitor,
  Moon,
  Palette,
  Plus,
  Puzzle,
  Radio,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  PackageCheck,
  Scale,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useOccasion } from '../../hooks/useSeason';
import { useT } from '../../i18n';
import { LANGUAGES, type Language } from '../../i18n/languages';
import { backend } from '../../lib/backend';
import { isHighContrast, seasonalPalette, THEMES, type ThemeInfo } from '../../lib/themes';
import { themeName } from '../../lib/themeName';
import type { AppInfo } from '../../lib/types';
import {
  useSystemContrast,
  useSystemForcedColors,
  useThemeKind,
  useThemePalette,
} from '../../hooks/useTheme';
import {
  ARDUINO_WARNINGS,
  CODE_FONTS,
  TEXT_SCALES,
  useSettings,
  type CodeFont,
  type Density,
  type ThemeMode,
  validUrls,
} from '../../store/settings';
import { useSettingsDialog, type SettingsSection } from '../../store/settingsDialog';
import { useTerminals } from '../../store/terminal';
import { Modal } from '../Modal';
import { EditorSettings } from './EditorSettings';
import { LanguagesSettings } from './LanguagesSettings';
import { ShellIntegrationSetting } from './ShellIntegrationSetting';
import { ImportSettingsSetting } from './ImportSettingsSetting';
import { KeymapSettings } from './KeymapSettings';
import { LogSettings } from './LogSettings';
import { SeasonsSettings } from './SeasonsSettings';
import { TrustSettings } from './TrustSettings';
import { CompileCheckSetting } from '../build/CompileCheckBadge';
import { Select } from '../Select';
import { Segmented, Setting, Switch } from '../ui';
import { UpdateSettings } from '../updates/UpdateSettings';
import { PluginsSettings } from '../../plugins/ui/PluginsSettings';

// Settings › Prerequisites: loaded when the section is opened.
const PrerequisitesSettings = lazy(() => import('./PrerequisitesSettings'));
// Settings › AI (issue #58), with the kit's catalogue: loaded when the section is opened.
const AiSettings = lazy(() => import('../ai/aiEntry').then((m) => ({ default: m.AiSettings })));

const SECTIONS: { id: SettingsSection; icon: ReactNode }[] = [
  { id: 'general', icon: <SlidersHorizontal size={16} /> },
  { id: 'appearance', icon: <Palette size={16} /> },
  { id: 'editor', icon: <Code2 size={16} /> },
  { id: 'languages', icon: <FileCog size={16} /> },
  { id: 'keymap', icon: <Keyboard size={16} /> },
  { id: 'accessibility', icon: <Accessibility size={16} /> },
  { id: 'plugins', icon: <Puzzle size={16} /> },
  { id: 'logs', icon: <Radio size={16} /> },
  { id: 'ai', icon: <Sparkles size={16} /> },
  { id: 'prerequisites', icon: <PackageCheck size={16} /> },
  { id: 'about', icon: <Info size={16} /> },
];

export default function SettingsDialog() {
  const t = useT();
  const open = useSettingsDialog((s) => s.open);
  const section = useSettingsDialog((s) => s.section);
  const hide = useSettingsDialog((s) => s.hide);
  return (
    <Modal
      open={open}
      onClose={hide}
      title={t('settings.title')}
      icon={<Settings size={18} />}
      width={860}
      className="settings-dialog"
      resizable="settings"
    >
      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t('settings.title')}>
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`settings-nav-item${section === s.id ? ' active' : ''}`}
              aria-current={section === s.id ? 'page' : undefined}
              onClick={() => useSettingsDialog.setState({ section: s.id })}
            >
              {/* React tip: `layoutId` slides the same element from one button to the other. */}
              {section === s.id && (
                <motion.span layoutId="settings-nav-pill" className="settings-nav-pill" />
              )}
              <span className="settings-nav-icon">{s.icon}</span>
              <span>{t(`settings.sections.${s.id}`)}</span>
            </button>
          ))}
        </nav>
        <div className="settings-content">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={section}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14 }}
            >
              {section === 'general' && <General />}
              {section === 'appearance' && <Appearance />}
              {section === 'editor' && <EditorSettings />}
              {section === 'languages' && <LanguagesSettings />}
              {section === 'keymap' && <KeymapSettings />}
              {section === 'accessibility' && <AccessibilitySection />}
              {section === 'plugins' && <PluginsSettings />}
              {section === 'logs' && <LogSettings />}
              {section === 'ai' && (
                <Suspense fallback={null}>
                  <AiSettings />
                </Suspense>
              )}
              {section === 'prerequisites' && (
                <Suspense fallback={null}>
                  <PrerequisitesSettings />
                </Suspense>
              )}
              {section === 'about' && <About />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </Modal>
  );
}

/* ── General ─────────────────────────────────────────────────────────────── */

function LanguageSelect() {
  const t = useT();
  const language = useSettings((s) => s.language);
  // React tip: options built once (the list of languages is fixed).
  const options = useMemo(
    () =>
      LANGUAGES.map(({ code, name, flag: Flag }) => ({
        value: code,
        label: name,
        icon: <Flag className="flag" aria-hidden />,
      })),
    [],
  );
  return (
    <Select<Language>
      className="settings-select"
      aria-label={t('settings.language')}
      value={language}
      onChange={(code) => useSettings.getState().set({ language: code })}
      options={options}
    />
  );
}

function General() {
  const t = useT();
  const workspaceTabs = useSettings((s) => s.workspaceTabs);
  const fileNesting = useSettings((s) => s.fileNesting);
  const justMyCode = useSettings((s) => s.justMyCode);
  const upToDateCheck = useSettings((s) => s.upToDateCheck);
  return (
    <div className="settings-section">
      <Setting title={t('settings.language')} desc={t('settings.languageDesc')}>
        <LanguageSelect />
      </Setting>
      <ImportSettingsSetting />
      <h3>{t('settings.workspaces')}</h3>
      <Setting title={t('settings.workspaceTabs')} desc={t('settings.workspaceTabsDesc')}>
        <Switch
          label={t('settings.workspaceTabs')}
          on={workspaceTabs}
          onChange={(on) => useSettings.getState().set({ workspaceTabs: on })}
        />
      </Setting>
      <ShellIntegrationSetting />
      <Setting title={t('explorer.nesting.label')} desc={t('explorer.nesting.desc')}>
        <Switch
          label={t('explorer.nesting.label')}
          on={fileNesting}
          onChange={(on) => useSettings.getState().set({ fileNesting: on })}
        />
      </Setting>
      <TrustSettings />
      <h3>{t('dock.panels.terminal')}</h3>
      <Setting title={t('terminal.defaultShell')} desc={t('terminal.settingDesc')}>
        <DefaultShellSelect />
      </Setting>
      <h3>{t('build.group')}</h3>
      <Setting title={t('netfx.setting')} desc={t('netfx.settingDesc')}>
        <CompileCheckSetting />
      </Setting>
      <Setting title={t('build.upToDate.label')} desc={t('build.upToDate.desc')}>
        <Switch
          label={t('build.upToDate.label')}
          on={upToDateCheck}
          onChange={(on) => useSettings.getState().set({ upToDateCheck: on })}
        />
      </Setting>
      <h3>{t('debug.group')}</h3>
      <Setting title={t('debug.justMyCode.label')} desc={t('debug.justMyCode.desc')}>
        <Switch
          label={t('debug.justMyCode.label')}
          on={justMyCode}
          onChange={(on) => useSettings.getState().set({ justMyCode: on })}
        />
      </Setting>
      <h3>{t('boards.settings.title')}</h3>
      <BoardsSettings />
    </div>
  );
}

/** Boards of the Arduino ecosystem (ADR 0019): the data folder and the warning level. */
function BoardsSettings() {
  const t = useT();
  const privateData = useSettings((s) => s.arduinoPrivateData);
  const warnings = useSettings((s) => s.arduinoWarnings);
  const urls = useSettings((s) => s.arduinoAdditionalUrls);
  return (
    <>
      <Setting title={t('boards.settings.privateData')} desc={t('boards.settings.privateDataDesc')}>
        <Switch
          label={t('boards.settings.privateData')}
          on={privateData}
          onChange={(on) => {
            useSettings.getState().set({ arduinoPrivateData: on });
            void backend.boards.configure(on, urls).catch(() => {});
          }}
        />
      </Setting>
      <Setting title={t('boards.settings.urls')} desc={t('boards.settings.urlsDesc')}>
        <textarea
          className="input boards-urls"
          aria-label={t('boards.settings.urls')}
          rows={3}
          spellCheck={false}
          defaultValue={urls.join('\n')}
          onBlur={(e) => {
            const next = validUrls(e.target.value.split(/\s+/));
            if (next.join('\n') === urls.join('\n')) return;
            useSettings.getState().set({ arduinoAdditionalUrls: next });
            void backend.boards.configure(privateData, next).catch(() => {});
          }}
        />
      </Setting>
      <Setting title={t('boards.settings.warnings')} desc={t('boards.settings.warningsDesc')}>
        <Select
          aria-label={t('boards.settings.warnings')}
          value={warnings}
          options={ARDUINO_WARNINGS.map((level) => ({
            value: level,
            label: t(`boards.settings.warningLevels.${level}`),
          }))}
          onChange={(level) => useSettings.getState().set({ arduinoWarnings: level })}
        />
      </Setting>
    </>
  );
}

/** Shell of the new terminals: the detected ones, or automatic (empty). */
function DefaultShellSelect() {
  const t = useT();
  const value = useSettings((s) => s.defaultShell);
  const shells = useTerminals((s) => s.shells);
  // Detected once, on first need (the engine runs `wsl.exe` on Windows: off the UI thread).
  useEffect(() => {
    void useTerminals.getState().loadShells();
  }, []);
  const options = useMemo(() => {
    const auto = shells?.find((s) => s.isDefault);
    return [
      {
        value: '',
        label: auto ? t('terminal.autoShell', { shell: auto.name }) : t('terminal.auto'),
      },
      ...(shells ?? []).map((s) => ({ value: s.id, label: s.name, hint: s.program })),
    ];
  }, [shells, t]);
  return (
    <Select<string>
      className="settings-select"
      style={{ minWidth: 220 }}
      aria-label={t('terminal.defaultShell')}
      value={value}
      onChange={(id) => useSettings.getState().set({ defaultShell: id })}
      options={options}
      // A shell chosen before and no longer installed: its id is shown.
      placeholder={value}
    />
  );
}

/* ── Appearance ──────────────────────────────────────────────────────────── */

/** Accents offered: branch colours of the theme (variables), as in Gitsune. */
const ACCENTS = [
  '--lane-3',
  '--lane-0',
  '--lane-1',
  '--lane-2',
  '--lane-6',
  '--lane-5',
  '--lane-4',
];

/** Current value of a CSS variable of the theme (to save a colour, not a variable name). */
const readVar = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function Appearance() {
  const t = useT();
  const s = useSettings();
  const kind = useThemeKind();
  const palette = useThemePalette(kind);
  const systemContrast = useSystemContrast();
  const systemForced = useSystemForcedColors();
  const dark = THEMES.filter((theme) => theme.kind === 'dark');
  const light = THEMES.filter((theme) => theme.kind === 'light');

  return (
    <div className="settings-section">
      <Setting title={t('settings.mode')} desc={t('settings.modeDesc')}>
        <Segmented<ThemeMode>
          value={s.theme}
          onChange={(theme) => s.set({ theme })}
          options={[
            {
              value: 'system',
              label: (
                <>
                  <Monitor size={13} /> {t('settings.modeSystem')}
                </>
              ),
            },
            {
              value: 'dark',
              label: (
                <>
                  <Moon size={13} /> {t('settings.modeDark')}
                </>
              ),
            },
            {
              value: 'light',
              label: (
                <>
                  <Sun size={13} /> {t('settings.modeLight')}
                </>
              ),
            },
          ]}
        />
      </Setting>
      <ThemeFamily
        title={
          <>
            <Moon size={13} /> {t('settings.darkThemes')}
          </>
        }
        themes={dark}
        selected={s.darkTheme}
        onSelect={(id) => s.set({ darkTheme: id, ...(s.theme === 'light' && { theme: 'dark' }) })}
      />
      <ThemeFamily
        title={
          <>
            <Sun size={13} /> {t('settings.lightThemes')}
          </>
        }
        themes={light}
        selected={s.lightTheme}
        onSelect={(id) => s.set({ lightTheme: id, ...(s.theme === 'dark' && { theme: 'light' }) })}
      />
      <Setting
        title={t('settings.systemContrast')}
        desc={t(
          systemForced
            ? 'settings.systemContrastForced'
            : systemContrast
              ? 'settings.systemContrastOn'
              : 'settings.systemContrastDesc',
        )}
      >
        <Switch
          label={t('settings.systemContrast')}
          on={s.systemContrast}
          onChange={(systemContrast) => s.set({ systemContrast })}
        />
      </Setting>
      <Setting
        title={t('settings.accent')}
        desc={t(isHighContrast(palette) ? 'settings.accentHighContrast' : 'settings.accentDesc')}
      >
        <div className="accent-swatches">
          <button
            type="button"
            className={`swatch theme-accent${!s.accent ? ' selected' : ''}`}
            aria-label={t('settings.accentTheme')}
            data-tip={t('settings.accentTheme')}
            aria-pressed={!s.accent}
            onClick={() => s.set({ accent: '' })}
          >
            {!s.accent && <Check size={12} />}
          </button>
          {ACCENTS.map((v) => {
            const value = readVar(v);
            const selected = !!s.accent && s.accent === value;
            return (
              <button
                key={v}
                type="button"
                className={`swatch${selected ? ' selected' : ''}`}
                style={{ background: `var(${v})` }}
                aria-label={value}
                aria-pressed={selected}
                onClick={() => s.set({ accent: value })}
              >
                {selected && <Check size={12} />}
              </button>
            );
          })}
          <label className="swatch custom" data-tip={t('settings.accentCustom')}>
            <input
              type="color"
              aria-label={t('settings.accentCustom')}
              value={s.accent || readVar('--accent')}
              onChange={(e) => s.set({ accent: e.target.value })}
            />
            <Plus size={12} />
          </label>
          {s.accent && (
            <button
              type="button"
              className="icon-btn small"
              aria-label={t('common.reset')}
              data-tip={t('common.reset')}
              onClick={() => s.set({ accent: '' })}
            >
              <RotateCcw size={13} />
            </button>
          )}
        </div>
      </Setting>
      <SeasonsSettings />
      <h3>{t('settings.display')}</h3>
      <Setting title={t('settings.density')} desc={t('settings.densityDesc')}>
        <Segmented<Density>
          value={s.density}
          onChange={(density) => s.set({ density })}
          options={[
            { value: 'compact', label: t('settings.densityCompact') },
            { value: 'normal', label: t('settings.densityNormal') },
            { value: 'comfortable', label: t('settings.densityComfortable') },
          ]}
        />
      </Setting>
      <Setting title={t('settings.codeFont')} desc={t('settings.codeFontDesc')}>
        <Select<CodeFont>
          className="settings-select"
          aria-label={t('settings.codeFont')}
          value={s.codeFont}
          onChange={(codeFont) => s.set({ codeFont })}
          options={[
            { value: 'system', label: t('settings.codeFontSystem') },
            { value: 'cascadia', label: 'Cascadia Code' },
            { value: 'jetbrains', label: 'JetBrains Mono' },
            { value: 'fira', label: 'Fira Code' },
          ]}
        />
      </Setting>
      <Setting
        title={t('settings.codeSize')}
        desc={t('settings.codeSizeValue', { size: s.codeSize })}
      >
        <input
          className="range"
          type="range"
          aria-label={t('settings.codeSize')}
          min={10}
          max={20}
          step={0.5}
          value={s.codeSize}
          onChange={(e) => s.set({ codeSize: Number(e.target.value) })}
          style={{ fontFamily: CODE_FONTS[s.codeFont] }}
        />
      </Setting>
    </div>
  );
}

function ThemeFamily(props: {
  title: ReactNode;
  themes: ThemeInfo[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="theme-family">
      <div className="theme-family-title">{props.title}</div>
      <div className="theme-grid">
        {props.themes.map((theme) => (
          <ThemeCard
            key={theme.id}
            theme={theme}
            selected={props.selected === theme.id}
            onSelect={() => props.onSelect(theme.id)}
          />
        ))}
      </div>
    </div>
  );
}

/** Theme card: a miniature editor drawn with the theme's own variables (`data-palette`). */
function ThemeCard({
  theme,
  selected,
  onSelect,
}: {
  theme: ThemeInfo;
  selected: boolean;
  onSelect: () => void;
}) {
  const occasion = useOccasion();
  return (
    <button
      type="button"
      className={`theme-card${selected ? ' selected' : ''}`}
      onClick={onSelect}
      aria-pressed={selected}
    >
      {/* A "Seasons" theme shows the variant of the occasion of the day. */}
      <div
        className="theme-preview"
        data-palette={seasonalPalette(theme.id, occasion)}
        data-kind={theme.kind}
        aria-hidden
      >
        <div className="tp-side">
          <span />
          <span />
          <span />
        </div>
        <div className="tp-code">
          <p>
            <b className="tp-keyword">public class</b> <b className="tp-type">Order</b>
          </p>
          <p>
            &nbsp;&nbsp;<b className="tp-comment">// total</b>
          </p>
          <p>
            &nbsp;&nbsp;<b className="tp-method">Sum</b>(<b className="tp-string">"€"</b>,{' '}
            <b className="tp-number">42</b>)
          </p>
        </div>
      </div>
      <span className="theme-card-name">
        {themeName(theme)}
        {selected && (
          <span className="theme-check">
            <Check size={11} />
          </span>
        )}
      </span>
    </button>
  );
}

/* ── Accessibility ───────────────────────────────────────────────────────── */

function AccessibilitySection() {
  const t = useT();
  const s = useSettings();
  return (
    <div className="settings-section">
      <Setting title={t('settings.textSize')} desc={t('settings.textSizeDesc')}>
        <Segmented<string>
          value={String(s.textScale)}
          onChange={(value) => s.set({ textScale: Number(value) })}
          options={TEXT_SCALES.map((scale) => ({
            value: String(scale),
            label: `${Math.round(scale * 100)} %`,
          }))}
        />
      </Setting>
      <Setting title={t('settings.strongFocus')} desc={t('settings.strongFocusDesc')}>
        <Switch
          label={t('settings.strongFocus')}
          on={s.strongFocus}
          onChange={(strongFocus) => s.set({ strongFocus })}
        />
      </Setting>
      <Setting title={t('settings.animations')} desc={t('settings.animationsDesc')}>
        <Switch
          label={t('settings.animations')}
          on={s.animations}
          onChange={(animations) => s.set({ animations })}
        />
      </Setting>
    </div>
  );
}

// Licences and components: loaded when first opened.
const LicensesDialog = lazy(() => import('./LicensesDialog'));

/* ── About ───────────────────────────────────────────────────────────────── */

function About() {
  const t = useT();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [licenses, setLicenses] = useState(false);
  useEffect(() => {
    void backend.appInfo().then(setInfo);
  }, []);
  return (
    <div className="settings-section settings-about">
      <img src="/baku.svg" alt="" width={64} height={64} />
      <h2>Baku</h2>
      <p className="muted">{t('common.tagline')}</p>
      {info && <p className="faint">{t('common.version', { version: info.version })}</p>}
      <p className="faint">{t('settings.aboutLicence')}</p>
      <p className="faint">{t('settings.aboutIcons')}</p>
      <button type="button" className="btn small" onClick={() => setLicenses(true)}>
        <Scale size={14} aria-hidden /> {t('settings.licenses.open')}
      </button>
      {licenses && (
        <Suspense fallback={null}>
          <LicensesDialog open onClose={() => setLicenses(false)} />
        </Suspense>
      )}
      <UpdateSettings />
    </div>
  );
}
