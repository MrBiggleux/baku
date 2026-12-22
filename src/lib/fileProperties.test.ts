import { afterEach, describe, expect, it } from 'vitest';
import { fileEdit, fileForm, projectWithFile, resourceName } from './fileProperties';
import { setKnownFolders } from './locations';
import type { FileProperties, SolutionNode } from './types';

const LOGO: FileProperties = {
  project: '/shop/App/App.csproj',
  file: 'Assets/logo.svg',
  sdkStyle: true,
  buildAction: 'None',
  actions: ['None', 'Compile', 'Content', 'EmbeddedResource'],
  defaultManifestName: 'App.Assets.logo.svg',
  origin: { kind: 'sdk' },
};

describe('file properties', () => {
  afterEach(() => setKnownFolders([]));

  it('saves the changed values only', () => {
    const before = fileForm(LOGO);
    expect(before.copy).toBe('Never');
    expect(fileEdit(before, { ...before, generator: ' ' })).toBeNull();
    expect(fileEdit(before, { ...before, buildAction: 'EmbeddedResource' })).toEqual({
      buildAction: 'EmbeddedResource',
    });
    expect(
      fileEdit(before, { ...before, buildAction: 'EmbeddedResource', logicalName: ' logo ' }),
    ).toEqual({ buildAction: 'EmbeddedResource', metadata: { LogicalName: 'logo' } });
    const tool = fileForm({ ...LOGO, generator: 'Tool', copyToOutputDirectory: 'Always' });
    expect(fileEdit(tool, { ...tool, generator: '', copy: 'Never' })).toEqual({
      metadata: { Generator: null, CopyToOutputDirectory: 'Never' },
    });
  });

  it('keeps no value for a file out of the project, nor a name for what is not a resource', () => {
    const before = fileForm(LOGO);
    expect(fileEdit(before, { ...before, buildAction: '', copy: 'Always' })).toEqual({
      buildAction: '',
    });
    expect(fileEdit(before, { ...before, buildAction: 'Content', logicalName: 'left' })).toEqual({
      buildAction: 'Content',
    });
  });

  it('tells the name of the resource', () => {
    const form = fileForm(LOGO);
    expect(resourceName(LOGO, form)).toBeUndefined();
    const embedded = { ...form, buildAction: 'EmbeddedResource' };
    expect(resourceName(LOGO, embedded)).toBe('App.Assets.logo.svg');
    expect(resourceName(LOGO, { ...embedded, logicalName: 'logo' })).toBe('logo');
    // A .resx next to a class of its name: the host cannot tell, neither can the window.
    const resx: FileProperties = { ...LOGO, buildAction: 'EmbeddedResource' };
    expect(resourceName(resx, fileForm(resx))).toBeUndefined();
    // Without the name it had, the one of its path.
    const named: FileProperties = { ...resx, logicalName: 'logo', manifestName: 'logo' };
    expect(resourceName(named, { ...fileForm(named), logicalName: '' })).toBe(
      'App.Assets.logo.svg',
    );
  });

  it('is offered for the files of the projects of the solution', () => {
    const nodes: SolutionNode[] = [
      { type: 'project', name: 'App', path: 'App.csproj', kind: 'c-sharp' },
    ];
    expect(projectWithFile(nodes, 'Assets/logo.svg')).toBe('App.csproj');
    expect(projectWithFile(nodes, 'App.csproj')).toBeUndefined();
    setKnownFolders([{ id: 'ui', path: '/ui', name: 'ui' }]);
    expect(projectWithFile(nodes, '@ui/logo.svg')).toBeUndefined();
  });
});
