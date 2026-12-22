// The settings as Search everywhere finds them (issue #71, "Settings" tab): each setting of the
// Settings window with its section, by the keys of its title and description. Pure, tested
// (settingsIndex.test.ts): a key missing from the locales fails the type check.
import type { MessageKey, Translate } from '../i18n';
import type { SettingsSection } from '../store/settingsDialog';
import { matchPositions } from './quickOpen';

export interface SettingEntry {
  section: SettingsSection;
  title: MessageKey;
  desc?: MessageKey;
}

const S = (section: SettingsSection, title: MessageKey, desc?: MessageKey): SettingEntry => ({
  section,
  title,
  desc,
});

/** Every setting, in the order of the window. */
export const SETTINGS_INDEX: readonly SettingEntry[] = [
  S('general', 'settings.language', 'settings.languageDesc'),
  S('general', 'settings.workspaceTabs', 'settings.workspaceTabsDesc'),
  S('general', 'settings.shellIntegration', 'settings.shellIntegrationDesc'),
  S('general', 'trust.settings.title', 'trust.settings.desc'),
  S('general', 'explorer.nesting.label', 'explorer.nesting.desc'),
  S('general', 'terminal.defaultShell', 'terminal.settingDesc'),
  S('general', 'netfx.setting', 'netfx.settingDesc'),
  S('appearance', 'settings.mode', 'settings.modeDesc'),
  S('appearance', 'settings.darkThemes'),
  S('appearance', 'settings.lightThemes'),
  S('appearance', 'settings.systemContrast'),
  S('appearance', 'settings.accent'),
  S('appearance', 'seasons.settings.shown', 'seasons.settings.shownDesc'),
  S('appearance', 'seasons.settings.hemisphere', 'seasons.settings.hemisphereDesc'),
  S('appearance', 'seasons.settings.calendar', 'seasons.settings.calendarDesc'),
  S('appearance', 'seasons.settings.sky', 'seasons.settings.skyDesc'),
  S('appearance', 'seasons.settings.logo', 'seasons.settings.logoDesc'),
  S('appearance', 'settings.density', 'settings.densityDesc'),
  S('appearance', 'settings.codeFont', 'settings.codeFontDesc'),
  S('appearance', 'settings.codeSize'),
  S('editor', 'editor.settings.whitespace', 'editor.settings.whitespaceDesc'),
  S('editor', 'editor.settings.invisibleCharacters', 'editor.settings.invisibleCharactersDesc'),
  S('editor', 'editor.settings.indentGuides', 'editor.settings.indentGuidesDesc'),
  S('editor', 'editor.settings.rulers', 'editor.settings.rulersDesc'),
  S('editor', 'groups.minimap.show', 'groups.minimap.showDesc'),
  S('editor', 'groups.minimap.side'),
  S('editor', 'groups.minimap.size', 'groups.minimap.sizeDesc'),
  S('editor', 'groups.restore.title', 'groups.restore.desc'),
  S('editor', 'editor.settings.insertSpaces'),
  S('editor', 'editor.settings.tabSize', 'editor.settings.tabSizeDesc'),
  S('editor', 'editor.settings.indentSize', 'editor.settings.indentSizeDesc'),
  S('editor', 'editor.settings.detect', 'editor.settings.detectDesc'),
  S('editor', 'editor.settings.trimTrailingWhitespace'),
  S('editor', 'editor.settings.insertFinalNewline'),
  S('editor', 'editor.settings.formatOnSave'),
  S('editor', 'editor.settings.language', 'editor.settings.languageDesc'),
  // Languages and files (issue #72).
  S('languages', 'languages.servers.schemas', 'languages.servers.schemasDesc'),
  // Decompiled sources and SourceLink (issue #78).
  S('languages', 'decompiled.settings.decompiled', 'decompiled.settings.decompiledDesc'),
  S('languages', 'decompiled.settings.sourceLink', 'decompiled.settings.sourceLinkDesc'),
  S('languages', 'languages.formatters.title', 'languages.formatters.hint'),
  S('languages', 'languages.formatters.dotnetStyle', 'languages.formatters.dotnetStyleDesc'),
  S('languages', 'languages.exclusions.user', 'languages.exclusions.help'),
  S('languages', 'languages.exclusions.workspaceAi', 'languages.exclusions.workspaceAiHelp'),
  S('ai', 'languages.ai.title', 'languages.ai.help'),
  S('keymap', 'settings.keymap.preset', 'settings.keymap.presetDesc'),
  S('accessibility', 'settings.textSize', 'settings.textSizeDesc'),
  S('accessibility', 'settings.strongFocus', 'settings.strongFocusDesc'),
  S('accessibility', 'settings.animations', 'settings.animationsDesc'),
  S('logs', 'logs.network.enable', 'logs.network.enableHint'),
  S('logs', 'logs.network.remote', 'logs.network.remoteHint'),
  S('logs', 'logs.network.buffer', 'logs.network.bufferHint'),
  S('logs', 'logs.dotnet.path', 'logs.dotnet.pathHint'),
  S('plugins', 'settings.sections.plugins'),
  S('ai', 'settings.sections.ai'),
];

/** A setting found: its texts and the positions of the query in its title. */
export interface SettingMatch {
  entry: SettingEntry;
  label: string;
  /** The section, then the description. */
  hint: string;
  labelMatches?: number[];
}

/**
 * The settings matching a query, in the current language (pure, tested): the title first
 * (fuzzy, as the other tabs), then the words of the section and the description.
 */
export function searchSettings(query: string, t: Translate, limit = 50): SettingMatch[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const byTitle: SettingMatch[] = [];
  const byText: SettingMatch[] = [];
  for (const entry of SETTINGS_INDEX) {
    const label = t(entry.title);
    const section = t(`settings.sections.${entry.section}`);
    const desc = entry.desc ? t(entry.desc) : '';
    const hint = desc ? `${section} · ${desc}` : section;
    const labelMatches = matchPositions(query.trim(), label);
    if (labelMatches) byTitle.push({ entry, label, hint, labelMatches });
    else {
      const text = `${label} ${section} ${desc}`.toLowerCase();
      if (words.every((w) => text.includes(w))) byText.push({ entry, label, hint });
    }
  }
  return [...byTitle, ...byText].slice(0, limit);
}

/** Puts a setting under the eyes once its section is shown: scrolled to and flashed. */
export function revealSetting(label: string, tries = 20) {
  const element = [...document.querySelectorAll<HTMLElement>('.settings-content .setting')].find(
    (el) => el.firstElementChild?.firstElementChild?.textContent === label,
  );
  if (!element) {
    if (tries > 0) requestAnimationFrame(() => revealSetting(label, tries - 1));
    return;
  }
  element.scrollIntoView({ block: 'center' });
  element.classList.add('setting-found');
  setTimeout(() => element.classList.remove('setting-found'), 1600);
  element.querySelector<HTMLElement>('button, input, [tabindex="0"]')?.focus();
}
