// Breakpoints in decompiled code (ADR 0015) through the stores and the demo engine: symbols
// generated for an assembly show on it, its types then open in their sources (the lines the
// debugger knows, marked debuggable), the debugger's frames in them are `decompiled:`
// documents, and removing the symbols brings the plain decompilation back.
import { beforeEach, describe, expect, it } from 'vitest';
import { backend } from '../lib/backend';
import { decompiledLocation, decompiledPath } from '../lib/decompiled';
import type { DapStackFrame, Workspace } from '../lib/types';
import { useAssemblies } from './assemblies';
import { frameLocation } from './debug';
import { useLanguages } from './languages';

const DOMAIN =
  '/demo/contoso-shop/src/Contoso.Shop.Domain/bin/Debug/net8.0/Contoso.Shop.Domain.dll';

describe('debugging symbols of an assembly', () => {
  beforeEach(() => {
    useLanguages.getState().set({ decompileNoticeAccepted: true });
    useAssemblies.setState({ paths: [], entries: {}, members: {}, expanded: [] });
  });

  it('are generated, open the sources the debugger knows, and are removed', async () => {
    await useAssemblies.getState().add([DOMAIN]);
    const loaded = () => {
      const entry = useAssemblies.getState().entries[DOMAIN];
      return entry?.state === 'loaded' ? entry.info : null;
    };
    expect(loaded()?.symbols).toBeUndefined();

    await useAssemblies.getState().generateSymbols(DOMAIN);
    expect(loaded()?.symbols?.pdb).toBe(DOMAIN.replace(/\.dll$/, '.pdb'));

    // A type of the assembly opens in its source of the symbols, at the member's line.
    const file = await backend.assemblyDecompile(
      DOMAIN,
      'Contoso.Shop.Domain.Orders.Order',
      'csharp',
      {
        token: 1,
        name: 'AddLine',
      },
    );
    expect(file.path.startsWith(loaded()!.symbols!.folder)).toBe(true);
    const document = await backend.decompiled.read(file.path);
    expect(document.origin.debuggable).toBe(true);
    expect(document.text.split('\n')[(file.line ?? 0) - 1]).toContain('AddLine');

    // Removed: back to the plain decompilation, without symbols.
    await useAssemblies.getState().removeSymbols(DOMAIN);
    expect(loaded()?.symbols).toBeUndefined();
    const plain = await backend.assemblyDecompile(
      DOMAIN,
      'Contoso.Shop.Domain.Orders.Order',
      'csharp',
    );
    expect((await backend.decompiled.read(plain.path)).origin.debuggable).toBeFalsy();
  });

  it('turn the debugger’s frames in their sources into decompiled documents', () => {
    const workspace = { root: '/w' } as Workspace;
    const source = '/cache/decompiled/symbols/Lib-1a2b3c4d/Shop.Lib/Pricing.cs';
    const frame = (origin?: string): DapStackFrame => ({
      id: 1,
      name: 'Shop.Lib.Pricing.Total()',
      line: 9,
      column: 1,
      source: { name: 'Pricing.cs', path: source, ...(origin ? { origin } : {}) },
    });
    const location = frameLocation(workspace, frame('decompiled'));
    expect(location).toBe(decompiledLocation(source));
    expect(decompiledPath(location!)).toBe(source);
    // Any other file outside the workspace is no location.
    expect(frameLocation(workspace, frame())).toBeNull();
  });
});
