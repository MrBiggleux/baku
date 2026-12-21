import { describe, expect, it } from 'vitest';
import { occasionFor, skyState } from './seasons';

describe('seasons', () => {
  it('occasion of the date, or the chosen one', () => {
    const christmasEve = new Date(2026, 11, 24, 12);
    expect(occasionFor('auto', christmasEve, {})).toBe('christmas');
    expect(occasionFor('autumn', christmasEve, {})).toBe('autumn');
    expect(occasionFor('auto', new Date(2026, 6, 14, 12), { hemisphere: 'south' })).toBe('winter');
    expect(occasionFor('auto', new Date(2026, 3, 12, 12), { calendar: 'orthodox' })).toBe('easter');
  });

  it('the sky moves only with a "Seasons" theme and the animations', () => {
    const on = {
      setting: true,
      palette: 'seasonal-dark-winter',
      animations: true,
      reducedMotion: false,
    };
    expect(skyState(on)).toBe('on');
    expect(skyState({ ...on, setting: false })).toBe('off');
    expect(skyState({ ...on, palette: 'baku-dark' })).toBe('theme');
    expect(skyState({ ...on, animations: false })).toBe('animations');
    expect(skyState({ ...on, reducedMotion: true })).toBe('system');
  });
});
