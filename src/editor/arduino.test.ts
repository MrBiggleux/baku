import { describe, expect, it } from 'vitest';
import { isSketchSource, sketchCandidates } from './arduino';

describe('sources of Arduino sketches', () => {
  it('finds the sketch folders a source may belong to', () => {
    expect(sketchCandidates('Blink/Blink.ino')).toEqual(['Blink']);
    expect(sketchCandidates('Blink.ino')).toEqual(['']);
    // Under `src`, compiled recursively: the folder that holds `src` too.
    expect(sketchCandidates('Blink/src/Sensors.cpp')).toEqual(['Blink/src', 'Blink']);
    expect(sketchCandidates('src/drivers/Bme.h')).toEqual(['src/drivers', '']);
    expect(sketchCandidates('@ui/Blink/helper.h')).toEqual(['@ui/Blink']);
  });

  it('knows the sources arduino-cli compiles', () => {
    expect(isSketchSource('Blink.ino')).toBe(true);
    expect(isSketchSource('Sensors.CPP')).toBe(true);
    expect(isSketchSource('startup.S')).toBe(true);
    expect(isSketchSource('sketch.yaml')).toBe(false);
    expect(isSketchSource('Makefile')).toBe(false);
  });
});
