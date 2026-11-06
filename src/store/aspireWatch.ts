// .NET Aspire: when an AppHost run prints its dashboard's login address, a notification offers
// to open it (the token in the address signs the user in). Started once by App.tsx; light (the
// Aspire panel and its store stay out of the start-up path).
import { t } from '../i18n';
import { dashboardLogin } from '../lib/aspire/runtime';
import { backend } from '../lib/backend';
import { useOutput } from './output';
import { notify } from './toasts';

/** Lines of a run looked at: the address comes within its first lines. */
const HEAD = 400;

export function startAspireWatch() {
  const announced = new Set<string>();
  return useOutput.subscribe((state, previous) => {
    if (state.tabs === previous.tabs) return;
    for (const [tabId, tab] of Object.entries(state.tabs))
      for (const channel of tab.channels) {
        const id = `${tabId}\n${channel.key}`;
        if (channel.status !== 'running') {
          // A new run of the channel announces its dashboard again.
          if (channel.status === 'starting') announced.delete(id);
          continue;
        }
        if (announced.has(id) || channel.lines.length > HEAD) continue;
        const login = dashboardLogin(channel.lines);
        if (!login) continue;
        announced.add(id);
        notify.action(t('aspire.dashboardReady'), t('aspire.dashboardReadyHint'), {
          label: t('aspire.openDashboard'),
          run: () => void backend.openUrl(login),
        });
      }
  });
}
