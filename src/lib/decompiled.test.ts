import { describe, expect, it } from 'vitest';
import {
  assemblyFileName,
  declarationOf,
  decompiledLocation,
  decompiledPath,
  isDecompiled,
  isMetadataPath,
} from './decompiled';
import { displayPath, fromServerKeyPath, fromServerPath, serverPath } from './locations';
import { absolutePath } from './editorActions';
import { restoredState } from '../store/editorSession';
import { demoAssemblyLocation, demoDecompiled, DEMO_ILOGGER } from './backend/demoDecompiled';

const ROSLYN =
  '/tmp/MetadataAsSource/32e5/DecompilationMetadataAsSourceFileProvider/68ae/Console.cs';

describe('documents of assemblies (issue #78)', () => {
  it('locates Roslyn’s answers outside the workspace', () => {
    expect(isMetadataPath(ROSLYN)).toBe(true);
    expect(isMetadataPath('C:\\Users\\me\\AppData\\Local\\Temp\\MetadataAsSource\\a\\B.cs')).toBe(
      true,
    );
    expect(isMetadataPath('src/Api/Program.cs')).toBe(false);
    const location = fromServerPath(ROSLYN);
    expect(location).toBe(`decompiled:${ROSLYN}`);
    expect(fromServerKeyPath('csharp', ROSLYN)).toBe(location);
    expect(isDecompiled(location)).toBe(true);
    // Back to the engine and to the user: the absolute path.
    expect(serverPath(location)).toBe(ROSLYN);
    expect(decompiledPath(location)).toBe(ROSLYN);
    expect(displayPath(location)).toBe(ROSLYN);
    expect(absolutePath('/w', location)).toBe(ROSLYN);
    expect(decompiledLocation('C:\\Temp\\MetadataAsSource\\A.cs')).toBe(
      'decompiled:C:/Temp/MetadataAsSource/A.cs',
    );
    // Workspace files are unchanged.
    expect(fromServerPath('src/A.cs')).toBe('src/A.cs');
    expect(isDecompiled('src/A.cs')).toBe(false);
  });

  it('names the assembly and finds the declaration of a type', () => {
    expect(assemblyFileName({ file: '/x/ref/net8.0/System.Console.dll' })).toBe(
      'System.Console.dll',
    );
    expect(assemblyFileName({ assembly: 'Ardalis.GuardClauses' })).toBe('Ardalis.GuardClauses.dll');
    expect(assemblyFileName({})).toBe('');
    const source = '// header\nnamespace A\n{\n    public sealed class Guard : IGuardClause\n';
    expect(declarationOf(source, 'Ardalis.GuardClauses.Guard')).toEqual({ line: 4, column: 25 });
    expect(declarationOf('public delegate void Action<T>(T obj);', 'System.Action`1')).toEqual({
      line: 1,
      column: 22,
    });
    expect(declarationOf(source, 'Missing')).toEqual({ line: 1, column: 1 });
  });

  it('never restores them with the session', () => {
    const state = restoredState({
      groups: [
        { paths: ['src/A.cs', `decompiled:${ROSLYN}`], active: `decompiled:${ROSLYN}` },
        { paths: [`decompiled:${ROSLYN}`], active: null },
      ],
      activeGroup: 1,
      split: 'row',
      weights: [1, 1],
      pinned: [],
      views: {},
      savedAt: 0,
    });
    expect(state.groups).toHaveLength(1);
    expect(state.groups[0]).toMatchObject({ paths: ['src/A.cs'], active: 'src/A.cs' });
    expect(state.active).toBe('src/A.cs');
  });

  it('demo engine: a decompiled ILogger and its SourceLink original', async () => {
    const location = demoAssemblyLocation('ILogger');
    expect(location?.path).toBe(DEMO_ILOGGER);
    expect(demoAssemblyLocation('Order')).toBeNull();
    const document = await demoDecompiled.read(DEMO_ILOGGER);
    expect(document.origin).toMatchObject({
      kind: 'decompiled',
      assembly: 'Microsoft.Extensions.Logging.Abstractions',
      typeName: 'Microsoft.Extensions.Logging.ILogger',
    });
    const line = document.text.split('\n')[location!.range.start.line];
    expect(line.slice(location!.range.start.character)).toMatch(/^ILogger\b/);
    const { documents } = await demoDecompiled.sourceLinkDocuments('t', '/w', {
      assembly: document.origin.assembly!,
      file: document.origin.file!,
      typeName: document.origin.typeName!,
    });
    expect(documents[0]).toMatchObject({ host: 'raw.githubusercontent.com', allowed: true });
    const cached = await demoDecompiled.sourceLinkFetch(
      documents[0].url!,
      documents[0].name,
      document.origin,
    );
    const original = await demoDecompiled.read(cached);
    expect(original.origin.kind).toBe('source-link');
    expect(declarationOf(original.text, 'Microsoft.Extensions.Logging.ILogger').line).toBe(12);
    await expect(demoDecompiled.read('/etc/passwd')).rejects.toMatchObject({
      code: 'outside-workspace',
    });
  });
});
