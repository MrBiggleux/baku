import { describe, expect, it } from 'vitest';
import { isUnloaded, parseUnloaded, writeUnloaded } from './projectLoad';

describe('unloaded projects', () => {
  it('reads and writes `.baku/projects.json`', () => {
    const text = writeUnloaded(['src/Legacy/Legacy.csproj', 'src/Api/Api.csproj']);
    expect(text).toBe(
      '{\n  "version": 1,\n  "unloaded": [\n    "src/Api/Api.csproj",\n    "src/Legacy/Legacy.csproj"\n  ]\n}\n',
    );
    expect(parseUnloaded(text)).toEqual(['src/Api/Api.csproj', 'src/Legacy/Legacy.csproj']);
    expect(parseUnloaded('{ "unloaded": ["src\\\\Old\\\\Old.csproj", 3] }')).toEqual([
      'src/Old/Old.csproj',
    ]);
    expect(parseUnloaded('not json')).toEqual([]);
    expect(isUnloaded(['src/Old/Old.csproj'], 'SRC/old/Old.csproj')).toBe(true);
    expect(isUnloaded(['src/Old/Old.csproj'], 'src/Api/Api.csproj')).toBe(false);
  });
});
