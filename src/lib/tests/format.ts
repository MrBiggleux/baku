import type { Translate } from '../../i18n';
import type { DebugBlocker } from './debug';

/** Duration of a test or a run, as test runners show it (`< 1 ms`, `14 ms`, `1.25 s`). */
export function formatDuration(ms: number | undefined, t: Translate): string {
  if (ms === undefined) return '';
  if (ms < 1) return t('tests.duration.under');
  if (ms < 1000) return t('tests.duration.ms', { value: Math.round(ms) });
  return t('tests.duration.s', { value: (ms / 1000).toFixed(ms < 10_000 ? 2 : 1) });
}

/** Why "Debug" is disabled for a project (`debugBlocker` of lib/tests/debug.ts; `null`: it is not). */
export function debugUnavailableText(blocker: DebugBlocker | null, t: Translate): string | null {
  switch (blocker) {
    case null:
      return null;
    case 'karma':
      return t('tests.debugUnavailable.karma');
    case 'playwright':
      return t('tests.debugUnavailable.playwright');
    case 'netfx':
      return t('tests.debugUnavailable.netfx');
    default:
      return t('tests.debugUnavailable.unavailable');
  }
}
