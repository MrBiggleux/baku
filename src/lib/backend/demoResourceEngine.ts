/*
 * Engine methods of the demo for the file nesting (issue #61) and the .NET resource editors
 * (issue #62): nesting sources (`DependentUpon` of the legacy WPF tool, no `.filenesting.json`),
 * base64 reads of the demo's files (and the images pasted in a Markdown document, #74, kept in
 * memory as they are), and the generators, which "write" the designer files (and
 * `App.config` for a `.settings`) in memory, reported by the simulated watcher.
 */
import type { Backend } from './index';
import { demoContent, demoFs, setContent } from './demoFs';
import { DEMO_DEPENDENT, DEMO_DESIGNER, demoBase64, demoGenerated } from './demoResources';
import { demoFilesChanged } from './demoWatch';

/**
 * Binary files by `root\npath`: created by `createBase64` (pasted images), and the image of the
 * demo's README (issue #74: workspace images in the Markdown preview), a small PNG diagram.
 */
const binaries = new Map<string, string>([
  [
    '/demo/contoso-shop\ndocs/images/overview.png',
    'iVBORw0KGgoAAAANSUhEUgAAAWgAAAB4CAYAAADfRGj6AAACjklEQVR42u3ZoQ2AMBRFUQZjkmoGYysMBoPBoCCpAYVvIZCWHHEW4PGvabPt8QCgPI2PACDQAAg0gEADINAAAg2AQAMg0AACDYBAAwg0AAINgEADCDQAAg0g0AAINIBAAyDQAAg0gEADINAAAg2AQAMg0AACDYBAAwg0AAININAACDQAAg0g0AAINIBA39OGngdK/2FsZF++21egHbB97WtfgcYBY1/7FhPocY4kqPWAx3UiQa37xmUggUALtEALtEALtEALtEALtEALNAIt0AIt0AIt0AIt0AIt0AIt0Ai0QAu0QAu0QAu0QAu0QAu0QCPQAi3QAi3QAi3QAi3QAi3QAo1AC7RAC7RAC7RAC7RAC7RAC7RACzQCLdACLdACLdACLdACLdACLdAItEALtEALtEALtEALtEALtEAj0AIt0AIt0AIt0AIt0AIt0AKNQAv0JYSuaAL9LNA17Su+Ao1AC7RAC7RAC7RAC7RAC7RACzQCLdAC7ZHQI6FHQo+EAi3QAi3QAo1AC7RAC7RAC7RAC7RAC7RACzQCLdACLdACLdACLdACLdACLdDiK9AItEALtEALtEALtEALtEALtEAj0AIt0AIt0AIt0AIt0AIt0AKNQAu0QAu0QAu0QAu0QAu0QAs0Ai3QAi3QAi3QAi3QAi3QAi3QCLRAC7RAC7RAC7RAC7RAC7RAC7RAI9ACLdACLdAC/cbA5KvpgLEvvUAb2AHb174CbWAHbF/78t9AAyDQAAINgEADINAAAg2AQAMINAACDSDQAAg0AAININAACDSAQAMg0AAINIBAAyDQAAINgEADCDQAAg2AQAMINAACDSDQAAg0AAININAACDSAQAMg0AAINIBAA5DjBDHm2CBk/ChhAAAAAElFTkSuQmCC',
  ],
]);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function generate(root: string, path: string, kind: 'resx' | 'settings') {
  await sleep(250);
  const result = demoGenerated(path, kind);
  // Only the designer file is rewritten; App.config is left as it is in the demo.
  const designer = result.written.find((p) => p.endsWith('.Designer.cs'));
  if (designer) {
    setContent(root, designer, DEMO_DESIGNER(path));
    demoFilesChanged(root, [designer]);
  }
  return result;
}

export const demoResourceEngine: Pick<
  Backend,
  'nestingRead' | 'readBase64' | 'createBase64' | 'generateResxDesigner' | 'generateSettings'
> = {
  nestingRead: async (_root, projects) => ({
    projects: projects.map((path) => ({ path, dependentUpon: DEMO_DEPENDENT[path] ?? [] })),
  }),
  readBase64: async (root, path) => {
    const binary = binaries.get(`${root}\n${path}`);
    if (binary !== undefined) return binary;
    const text = await demoContent(root, path);
    if (text === undefined) throw { code: 'not-found', subject: path };
    return demoBase64(text);
  },
  createBase64: async (root, path, data) => {
    await demoFs.createFile(root, path, '');
    binaries.set(`${root}\n${path}`, data);
  },
  generateResxDesigner: (_tabId, root, path) => generate(root, path, 'resx'),
  generateSettings: (_tabId, root, path) => generate(root, path, 'settings'),
};
