/*
 * Engine methods of the demo for the file nesting (issue #61) and the .NET resource editors
 * (issue #62): nesting sources (`DependentUpon` of the legacy WPF tool, no `.filenesting.json`),
 * base64 reads of the demo's files, and the generators, which "write" the designer files (and
 * `App.config` for a `.settings`) in memory, reported by the simulated watcher.
 */
import type { Backend } from './index';
import { demoContent, setContent } from './demoFs';
import { DEMO_DEPENDENT, DEMO_DESIGNER, demoBase64, demoGenerated } from './demoResources';
import { demoFilesChanged } from './demoWatch';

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
  'nestingRead' | 'readBase64' | 'generateResxDesigner' | 'generateSettings'
> = {
  nestingRead: async (_root, projects) => ({
    projects: projects.map((path) => ({ path, dependentUpon: DEMO_DEPENDENT[path] ?? [] })),
  }),
  readBase64: async (root, path) => {
    const text = await demoContent(root, path);
    if (text === undefined) throw { code: 'not-found', subject: path };
    return demoBase64(text);
  },
  generateResxDesigner: (_tabId, root, path) => generate(root, path, 'resx'),
  generateSettings: (_tabId, root, path) => generate(root, path, 'settings'),
};
