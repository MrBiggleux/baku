import type { Messages } from '../../index';

export const settings: Messages['settings'] = {
  title: 'Podešavanja',
  sections: {
    general: 'Opšte',
    appearance: 'Izgled',
    accessibility: 'Pristupačnost',
    about: 'O programu',
  },
  workspaces: 'Radni prostori',
  workspaceTabs: 'Kartice radnih prostora',
  workspaceTabsDesc:
    'Otvaranje rešenja ili fascikle otvara ga u novoj glavnoj kartici, kao Rider na macOS-u. Isključeno: zamenjuje radni prostor tekuće kartice, a ostale kartice se zatvaraju.',
  display: 'Prikaz',
  aboutLicence: 'Slobodan softver pod MIT licencom, deo paketa Bestiaire.',
  aboutIcons:
    'Ikone fajlova: Material Icon Theme (MIT licenca). Komponente trećih strana i licence: docs/licenses.md.',
  language: 'Jezik',
  languageDesc: 'Jezik interfejsa; promena je trenutna.',
  theme: 'Tema',
  mode: 'Režim',
  modeDesc: 'Sistemski režim prati svetlo/tamno podešavanje operativnog sistema.',
  modeSystem: 'Sistemski',
  modeDark: 'Tamni',
  modeLight: 'Svetli',
  darkThemes: 'Tamne teme',
  lightThemes: 'Svetle teme',
  accent: 'Boja naglaska',
  accentDesc: 'Dugmad, izbor, fokus.',
  accentTheme: 'Boja teme',
  accentCustom: 'Prilagođena boja',
  accentHighContrast:
    'Tema visokog kontrasta zadržava sopstvenu boju naglaska, izabranu da ostane čitljiva.',
  systemContrast: 'Sistemski visoki kontrast',
  systemContrastDesc:
    'Kada sistem traži visoki kontrast (macOS: Increase contrast; Windows: teme kontrasta), tema visokog kontrasta zamenjuje izabranu.',
  systemContrastForced:
    'Uključena je Windows tema kontrasta: Baku preuzima njene boje (pozadina, tekst, izbor) i prati njen svetli ili tamni režim. Kad je isključeno, Windows nameće svoje boje celom interfejsu, pa se može izgubiti isticanje sintakse.',
  systemContrastOn:
    'Sistem traži visoki kontrast: prikazuje se tema visokog kontrasta umesto izabrane.',
  density: 'Gustina',
  densityDesc: 'Visina redova u stablima i listama.',
  densityCompact: 'Zbijeno',
  densityNormal: 'Normalno',
  densityComfortable: 'Prozračno',
  codeFont: 'Font koda',
  codeFontDesc: 'Editor, terminal i razlike.',
  codeFontSystem: 'Sistemski (monospace)',
  codeSize: 'Veličina koda',
  codeSizeValue: '{size} px',
  textSize: 'Veličina teksta',
  textSizeDesc: 'Uvećava ceo interfejs (tekst, ikone, razmake).',
  strongFocus: 'Pojačan fokus',
  strongFocusDesc: 'Debeo obris oko aktivnog elementa pri kretanju tastaturom.',
  animations: 'Animacije',
  animationsDesc: 'Prelazi u interfejsu (isključeni i kada sistem smanjuje animacije).',
};
