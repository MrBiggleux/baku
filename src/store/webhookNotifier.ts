// Webhook notifier (issue #49): loaded only when webhooks are on (store/integrations.ts). Follows
// the output channels; a build, a test run or a debug session that ends is sent to the webhooks
// of its workspace that ask for it (the engine filters and posts, lib/connectors/webhookEvents.ts
// writes the text). A failure to deliver goes to the notification centre, never a dialog.
import { t } from '../i18n';
import { backend } from '../lib/backend';
import type { WebhookNotification } from '../lib/connectors/types';
import { justEnded, notificationOf } from '../lib/connectors/webhookEvents';
import { useIntegrations } from './integrations';
import { useOutput } from './output';
import { notify } from './toasts';
import { useWorkspace } from './workspace';

let started = false;

export function startWebhookNotifier() {
  if (started) return;
  started = true;
  useOutput.subscribe((state, previous) => {
    if (state.tabs === previous.tabs || !useIntegrations.getState().enabled.webhooks) return;
    for (const [tabId, tab] of Object.entries(state.tabs)) {
      const before = previous.tabs[tabId]?.channels;
      for (const channel of tab.channels) {
        const old = before?.find((c) => c.key === channel.key);
        if (!justEnded(old?.status, channel.status)) continue;
        const workspace = useWorkspace.getState().tabs.find((w) => w.id === tabId)?.workspace;
        if (!workspace) continue;
        const notification = notificationOf(
          {
            key: channel.key,
            kind: channel.kind,
            label: channel.label,
            status: channel.status,
            durationMs: channel.exit?.durationMs ?? null,
          },
          workspace.name,
          t,
        );
        if (notification) void send(workspace.path, notification);
      }
    }
  });
}

async function send(workspace: string, notification: WebhookNotification) {
  try {
    const deliveries = await backend.connectors.sendWebhooks(workspace, notification);
    for (const d of deliveries)
      if (d.error) notify.error(t('connectors.webhooks.failed'), d.error);
      else if (d.status !== null && d.status >= 300)
        notify.warning(t('connectors.webhooks.refused', { status: String(d.status) }));
  } catch (error) {
    notify.error(t('connectors.webhooks.failed'), error);
  }
}
