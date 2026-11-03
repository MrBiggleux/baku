// Webhook notifications (issue #49), pure: which ends of output channels are worth a message
// (a build, a test run, a debug session that was running and stopped), and its translated text.
import type { Translate } from '../../i18n';
import type { WebhookEvent, WebhookNotification } from './types';

/** What the notifier needs of an output channel (store/output.ts). */
export interface ChannelEnd {
  key: string;
  kind: 'task' | 'build' | 'debug';
  label: string;
  status: string;
  durationMs: number | null;
}

/** Channels of the test runs (`testChannel` of store/tests.ts). */
const isTestChannel = (key: string) => key.startsWith('tests:') || key.startsWith('test:');

export function eventOf(channel: Pick<ChannelEnd, 'key' | 'kind'>): WebhookEvent | null {
  if (channel.kind === 'build') return 'build';
  if (channel.kind === 'debug') return 'debug';
  return isTestChannel(channel.key) ? 'test' : null;
}

const RUNNING = new Set(['starting', 'running']);
const ENDED = new Set(['succeeded', 'failed', 'stopped']);

/** A channel that just ended: from running to succeeded, failed or stopped. */
export const justEnded = (before: string | undefined, after: string) =>
  before !== undefined && RUNNING.has(before) && ENDED.has(after);

export function notificationOf(
  channel: ChannelEnd,
  workspace: string,
  t: Translate,
): WebhookNotification | null {
  const event = eventOf(channel);
  if (!event || !ENDED.has(channel.status)) return null;
  const status = channel.status as WebhookNotification['status'];
  const seconds = channel.durationMs === null ? null : Math.round(channel.durationMs / 1000);
  return {
    event,
    status,
    title: t(`connectors.webhooks.message.${status}`, { what: channel.label }),
    text: seconds === null ? '' : t('connectors.webhooks.message.duration', { seconds }),
    workspace,
    durationMs: channel.durationMs,
  };
}
