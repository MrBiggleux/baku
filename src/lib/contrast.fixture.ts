// Shared by contrast.test.ts and themes.test.ts.

/**
 * `color-mix(in srgb, <accent>, <tint>)` as the browser computes `--accent-hover` (themes.css),
 * for a tint such as `black 15%`.
 */
export function hoverColour(accent: string, tint: string): string {
  const [, name, percent] = /^(black|white) (\d+)%$/.exec(tint)!;
  const target = name === 'white' ? 255 : 0;
  const channels = [1, 3, 5].map((i) => {
    const c = parseInt(accent.slice(i, i + 2), 16);
    return Math.round(c + ((target - c) * Number(percent)) / 100);
  });
  return `#${channels.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}
