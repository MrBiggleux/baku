import { describe, expect, it } from 'vitest';
import { accentColors, contrastRatio } from './contrast';
import { hoverColour } from './contrast.fixture';

describe('contrast', () => {
  it('computes the WCAG ratio, in either order', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrastRatio('#ffffff', '#f9a825')).toBeCloseTo(1.97, 2);
  });

  it('chooses the text of an accent, and a hover away from it', () => {
    expect(accentColors('#6a4bcf')).toEqual({ text: '#ffffff', hoverTint: 'black 15%' });
    expect(accentColors('#f5d76e')).toEqual({ text: '#14111f', hoverTint: 'white 20%' });
    // White 4.32:1, #14111f 4.31:1: only black is readable.
    expect(accentColors('#00897b')).toEqual({ text: '#000000', hoverTint: 'white 20%' });
  });

  it('leaves the colours of the theme without a `#rrggbb` accent', () => {
    expect(accentColors('')).toBeNull();
    expect(accentColors('var(--x)')).toBeNull();
  });

  it('stays readable (WCAG AA) on any free colour, at rest and hovered', () => {
    let worst = 21;
    for (let r = 0; r <= 255; r += 15)
      for (let g = 0; g <= 255; g += 15)
        for (let b = 0; b <= 255; b += 15) {
          const accent = `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
          const { text, hoverTint } = accentColors(accent)!;
          const hovered = hoverColour(accent, hoverTint);
          worst = Math.min(worst, contrastRatio(accent, text), contrastRatio(hovered, text));
        }
    expect(worst).toBeGreaterThanOrEqual(4.5);
  });
});
