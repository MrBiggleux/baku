// Theme of xterm.js built from the CSS variables of the current palette (styles/themes.css):
// never a colour written here. xterm.js draws on a canvas and needs real colours, so each
// variable is resolved by the browser through a probe element (system colours of the forced
// colours mode, `color-mix()`… become `rgb(…)`).
import type { ITheme } from '@xterm/xterm';

const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const;
const capital = (name: string) => name[0].toUpperCase() + name.slice(1);

/** Colours of the terminal, read where the terminal is (it inherits the palette of <html>). */
export function terminalTheme(element: Element): ITheme {
  const probe = document.createElement('span');
  probe.style.display = 'none';
  element.appendChild(probe);
  const resolve = (variable: string) => {
    probe.style.color = `var(${variable})`;
    return getComputedStyle(probe).color;
  };
  const theme: ITheme = {
    background: resolve('--editor-bg'),
    foreground: resolve('--text'),
    cursor: resolve('--accent'),
    cursorAccent: resolve('--editor-bg'),
    selectionBackground: resolve('--editor-selection'),
    selectionInactiveBackground: resolve('--editor-line-highlight'),
    scrollbarSliderBackground: resolve('--border'),
    scrollbarSliderHoverBackground: resolve('--border-strong'),
    scrollbarSliderActiveBackground: resolve('--text-faint'),
  };
  const colours = theme as Record<string, string>;
  for (const name of ANSI) {
    colours[name] = resolve(`--ansi-${name}`);
    colours[`bright${capital(name)}`] = resolve(`--ansi-bright-${name}`);
  }
  probe.remove();
  return theme;
}
