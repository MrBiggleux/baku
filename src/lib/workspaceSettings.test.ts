import { describe, expect, it } from 'vitest';
import {
  EMPTY_WORKSPACE_SETTINGS,
  mergePatterns,
  parseWorkspaceSettings,
  writeWorkspaceSettings,
} from './workspaceSettings';

describe('workspace settings', () => {
  it('reads the exclusions of .baku/settings.json, comments allowed', () => {
    const text = `{
  // Generated code
  "files.exclude": ["dist/", "  ", 3, "*.min.js"],
  "ai.exclude": ["infra/secrets/"],
  "url": "https://example.org/a//b"
}`;
    expect(parseWorkspaceSettings(text)).toEqual({
      filesExclude: ['dist/', '*.min.js'],
      aiExclude: ['infra/secrets/'],
    });
    expect(parseWorkspaceSettings(null)).toEqual(EMPTY_WORKSPACE_SETTINGS);
    expect(parseWorkspaceSettings('{ broken')).toEqual(EMPTY_WORKSPACE_SETTINGS);
    expect(parseWorkspaceSettings('[1]')).toEqual(EMPTY_WORKSPACE_SETTINGS);
  });

  it('writes them back, keeping the other keys', () => {
    const before = '{ "other": true, "ai.exclude": ["x"] }';
    const after = writeWorkspaceSettings(before, { filesExclude: ['out/ '], aiExclude: [] });
    expect(JSON.parse(after)).toEqual({ other: true, 'files.exclude': ['out/'] });
    expect(after.endsWith('\n')).toBe(true);
    expect(writeWorkspaceSettings(null, EMPTY_WORKSPACE_SETTINGS)).toBe('{}\n');
  });

  it('merges the user and workspace patterns once each', () => {
    expect(mergePatterns(['dist/', '*.log'], [' *.log', 'tmp/'])).toEqual([
      'dist/',
      '*.log',
      'tmp/',
    ]);
  });
});
