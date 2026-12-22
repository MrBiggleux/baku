// Workspace trust in the demo (ADR 0023): the simulated workspaces are trusted, except the
// folders put in `baku.demo.trust` (screenshots, trying the question out).
import type { TrustDecision, TrustStatus } from '../types';
import type { Backend } from './index';

const KEY = 'baku.demo.trust';

/** Decisions of this page, on top of the saved ones (no storage: these only). */
let decided: Record<string, TrustStatus> | null = null;

function decisions(): Record<string, TrustStatus> {
  if (decided) return decided;
  try {
    decided = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, TrustStatus>;
  } catch {
    decided = {};
  }
  return decided;
}

/** Replaces the decisions of the demo (tests). */
export function setDemoTrust(next: Record<string, TrustStatus>) {
  decided = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Kept for this page only.
  }
}

/** The nearest decision above a folder, as the engine does. */
export function nearestTrust(
  known: Readonly<Record<string, TrustStatus>>,
  path: string,
): TrustStatus | undefined {
  for (let folder = path; folder; folder = folder.slice(0, folder.lastIndexOf('/')))
    if (known[folder]) return known[folder];
  return undefined;
}

export const demoTrust: Pick<Backend, 'trustStatus' | 'setTrust' | 'listTrust'> = {
  trustStatus: async (root) => nearestTrust(decisions(), root) ?? 'trusted',
  setTrust: async (path, decision) =>
    setDemoTrust({ ...decisions(), [path]: decision ?? 'unknown' }),
  listTrust: async () =>
    Object.entries(decisions())
      .filter((entry): entry is [string, TrustDecision] => entry[1] !== 'unknown')
      .map(([path, decision]) => ({ path, decision })),
};
