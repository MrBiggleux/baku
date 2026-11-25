import { describe, expect, it } from 'vitest';
import {
  colorName,
  contrast,
  findColors,
  formatColor,
  hsvToRgb,
  parseColor,
  rgbToHsv,
  toHex,
} from './color';

describe('color tool', () => {
  it('reads CSS, XAML and .NET colours', () => {
    expect(parseColor('#1E90FF')).toEqual({ r: 30, g: 144, b: 255, a: 1 });
    expect(parseColor('#f00')).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor('#ff000080')).toEqual({ r: 255, g: 0, b: 0, a: 0.502 });
    expect(parseColor('#80FF0000', 'argb')).toEqual({ r: 255, g: 0, b: 0, a: 0.502 });
    expect(parseColor('rgb(30 144 255 / 50%)')).toEqual({ r: 30, g: 144, b: 255, a: 0.5 });
    expect(parseColor('rgba(30, 144, 255, 0.25)')).toEqual({ r: 30, g: 144, b: 255, a: 0.25 });
    expect(parseColor('hsl(210, 100%, 56%)')).toEqual({ r: 31, g: 143, b: 255, a: 1 });
    expect(parseColor('dodgerblue')).toEqual({ r: 30, g: 144, b: 255, a: 1 });
    expect(parseColor('Color.FromArgb(128, 30, 144, 255)')).toEqual({
      r: 30,
      g: 144,
      b: 255,
      a: 0.502,
    });
    expect(parseColor('oklch(65.2% 0.19 253.2)')).toMatchObject({ b: 255 });
    expect(parseColor('#12345')).toBeNull();
    expect(parseColor('rgb(1, 2)')).toBeNull();
  });

  it('writes every syntax and keeps HSV round trips', () => {
    const c = { r: 30, g: 144, b: 255, a: 1 };
    expect(formatColor(c, 'hex')).toBe('#1e90ff');
    expect(formatColor({ ...c, a: 0.5 }, 'rgb')).toBe('rgb(30 144 255 / 0.5)');
    expect(formatColor(c, 'hsl')).toBe('hsl(210 100% 56%)');
    expect(formatColor(c, 'xaml')).toBe('#FF1E90FF');
    expect(formatColor({ ...c, a: 0.5 }, 'csharp')).toBe('Color.FromArgb(128, 30, 144, 255)');
    expect(formatColor(c, 'name')).toBe('dodgerblue');
    expect(formatColor(c, 'oklch')).toBe('oklch(65.2% 0.19 253.2)');
    expect(toHex({ ...c, a: 0.5 }, 'argb', true)).toBe('#801E90FF');
    expect(colorName({ r: 1, g: 2, b: 3, a: 1 })).toBeNull();
    expect(hsvToRgb(rgbToHsv(c))).toEqual(c);
  });

  it('measures WCAG contrast', () => {
    const black = { r: 0, g: 0, b: 0, a: 1 };
    const white = { r: 255, g: 255, b: 255, a: 1 };
    expect(contrast(black, white)).toMatchObject({ ratio: 21, aa: true, aaa: true });
    expect(contrast({ r: 118, g: 118, b: 118, a: 1 }, white)).toMatchObject({
      ratio: 4.54,
      aa: true,
      aaa: false,
    });
    expect(contrast({ r: 150, g: 150, b: 150, a: 1 }, white).aa).toBe(false);
  });

  it('finds colours in code for the swatches', () => {
    const css = findColors('a { color: #1e90ff; background: rgb(0 0 0 / 50%); }', 'css');
    expect(css.map((c) => c.source)).toEqual(['#1e90ff', 'rgb(0 0 0 / 50%)']);
    const xaml = findColors('<SolidColorBrush Color="#801E90FF" />', 'xaml');
    expect(xaml[0].color).toEqual({ r: 30, g: 144, b: 255, a: 0.502 });
    const cs = findColors(
      '#region x\nvar c = "#1e90ff"; var d = Color.FromArgb(30, 144, 255); // #abc',
      'code',
    );
    expect(cs.map((c) => c.source)).toEqual(['#1e90ff', 'Color.FromArgb(30, 144, 255)']);
  });
});
