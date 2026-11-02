import type { Messages } from '../../index';

export const settings: Messages['settings'] = {
  title: 'Settings',
  sections: {
    general: 'General',
    appearance: 'Appearance',
    accessibility: 'Accessibility',
    about: 'About',
  },
  workspaces: 'Workspaces',
  workspaceTabs: 'Workspace tabs',
  workspaceTabsDesc:
    'Opening a solution or a folder opens it in a new main tab, as Rider on macOS. Off: it replaces the workspace of the current tab, and the other tabs are closed.',
  display: 'Display',
  aboutLicence: 'Free software under the MIT licence, member of the Bestiaire suite.',
  aboutIcons:
    'File icons: Material Icon Theme (MIT licence). Third-party components and licences: docs/licenses.md.',
  language: 'Language',
  languageDesc: 'Interface language; the change is immediate.',
  theme: 'Theme',
  mode: 'Mode',
  modeDesc: 'System follows your OS light/dark setting.',
  modeSystem: 'System',
  modeDark: 'Dark',
  modeLight: 'Light',
  darkThemes: 'Dark themes',
  lightThemes: 'Light themes',
  accent: 'Accent colour',
  accentDesc: 'Buttons, selection, focus.',
  accentTheme: 'The theme’s own',
  accentCustom: 'Custom colour',
  accentHighContrast:
    'The high contrast theme keeps its own accent colour, chosen to stay readable.',
  systemContrast: 'System high contrast',
  systemContrastDesc:
    'When the system asks for high contrast (macOS: Increase contrast; Windows: contrast themes), the high contrast theme replaces the chosen one.',
  systemContrastForced:
    'A Windows contrast theme is on: Baku uses its colours (background, text, selection) and follows its light or dark mode. When off, Windows forces its colours on the whole interface, which may lose syntax highlighting.',
  systemContrastOn:
    'The system asks for high contrast: the high contrast theme is shown instead of the chosen one.',
  density: 'Density',
  densityDesc: 'Row height in trees and lists.',
  densityCompact: 'Compact',
  densityNormal: 'Normal',
  densityComfortable: 'Comfortable',
  codeFont: 'Code font',
  codeFontDesc: 'Editor, terminal and diffs.',
  codeFontSystem: 'System (monospace)',
  codeSize: 'Code size',
  codeSizeValue: '{size} px',
  textSize: 'Text size',
  textSizeDesc: 'Enlarges the whole interface (text, icons, spacing).',
  strongFocus: 'Stronger focus',
  strongFocusDesc: 'Thick outline around the active element when navigating with the keyboard.',
  animations: 'Animations',
  animationsDesc: 'Interface transitions (also off when the system reduces motion).',
};
