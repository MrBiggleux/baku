// Demo engine: the local history of the files (baku_core::local_history), in memory. The first
// save of a file also keeps the version the simulated disk held; Order.cs has a few versions
// already, for the screenshots.
import type { HistoryEntry, HistoryLabel } from '../types';
import { demoContent } from './demoFs';

interface Version extends HistoryEntry {
  text: string;
}

const versions = new Map<string, Version[]>();
const key = (root: string, path: string) => `${root}\n${path}`;
const MINUTE = 60_000;

/** Earlier versions of a demo file, built from its text the first time it is asked for. */
async function seeded(root: string, path: string): Promise<Version[]> {
  const k = key(root, path);
  const known = versions.get(k);
  if (known) return known;
  const list: Version[] = [];
  if (root === '/demo/contoso-shop' && path === 'src/Contoso.Shop.Domain/Orders/Order.cs') {
    const text = (await demoContent(root, path)) ?? '';
    const now = Date.now();
    const steps: [string, number, HistoryLabel][] = [
      [text.replace(/\n\s*public void Cancel\([\s\S]*?\n {4}\}\n/, '\n'), 3 * 24 * 60, 'original'],
      [
        text.replace('ArgumentOutOfRangeException.ThrowIfNegativeOrZero(quantity);\n', ''),
        2 * 60,
        'save',
      ],
      [text.replace(': lines are locked.', ': its lines cannot change.'), 25, 'save'],
    ];
    steps.forEach(([version, minutes, label], i) =>
      list.push({
        id: `demo-${i}`,
        time: now - minutes * MINUTE,
        size: new TextEncoder().encode(version).length,
        label,
        text: version,
      }),
    );
  }
  versions.set(k, list);
  return list;
}

let counter = 0;

const entry = ({ id, time, size, label }: Version): HistoryEntry => ({ id, time, size, label });

export const demoHistory = {
  async record(root: string, path: string, text: string, label: HistoryLabel) {
    const list = await seeded(root, path);
    const push = (t: string, l: HistoryLabel) => {
      const version: Version = {
        id: `v${++counter}`,
        time: Date.now(),
        size: new TextEncoder().encode(t).length,
        label: l,
        text: t,
      };
      list.push(version);
      return version;
    };
    if (!list.length) {
      const disk = await demoContent(root, path);
      if (disk !== undefined && disk !== text) push(disk, 'original');
    }
    if (list.at(-1)?.text === text) return null;
    return entry(push(text, label));
  },
  async list(root: string, path: string): Promise<HistoryEntry[]> {
    return (await seeded(root, path)).map(entry).reverse();
  },
  async read(root: string, path: string, id: string): Promise<string> {
    const found = (await seeded(root, path)).find((v) => v.id === id);
    if (!found) throw { code: 'not-found', subject: id };
    return found.text;
  },
};
