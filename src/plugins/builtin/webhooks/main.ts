// Built-in plugin `baku.webhooks` (issue #56, first built as an integration in #49): a message to
// Microsoft Teams (Workflows), Slack, Discord, Google Chat, Mattermost or any JSON service at
// the end of a build, a test run, a debug session or a task (issue #74) (`events.on`), for the webhooks of the
// `hooks` setting that follow that event (in every workspace, or in the one they name). The
// address of a webhook is a credential: kept in the plugin's keychain, sent by the private
// `webhooks` service of the core (the kit's payloads, public internet only). Bundled by
// `npm run plugins:build`.
import { definePlugin } from '@baku/plugin-api';
import type { Baku, EventMap } from '@baku/plugin-api';
import { codeOf, listSetting, service } from '../shared';

type T = Baku['l10n']['t'];

export interface Hook {
  id: string;
  name?: string;
  service?: string;
  build?: boolean;
  tests?: boolean;
  debug?: boolean;
  /** Tasks (npm scripts, custom tasks; issue #74): with `failuresOnly`, a failed task. */
  tasks?: boolean;
  failuresOnly?: boolean;
  enabled?: boolean;
  /** A workspace path (what was opened); empty: every workspace. */
  workspace?: string;
}

export type HookEvent = 'build' | 'tests' | 'debug' | 'task';
export type Status = 'succeeded' | 'failed' | 'stopped';

/** The end of a run, as the webhooks see it. */
export interface Ending {
  event: HookEvent;
  status: Status;
  /** What ended (`Contoso.Shop.sln`, a debug session). */
  what: string;
  workspace: string;
  workspacePath: string | null;
  durationMs: number | null;
  /** Lines of facts (`errors`, `tests`). */
  facts: [string, string][];
}

/** `WebhookMessage` of the kit. */
export interface Message {
  level: 'info' | 'success' | 'warning' | 'error';
  title: string;
  text: string;
  facts: { name: string; value: string }[];
  link: string;
  linkText: string;
  source: string;
  context: Record<string, unknown>;
}

/** Webhooks that follow an ending: enabled, its event, its workspace, failures if asked. */
export function targets(hooks: readonly Hook[], ending: Ending): Hook[] {
  const same = (a: string, b: string) =>
    a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();
  return hooks.filter(
    (hook) =>
      hook.enabled !== false &&
      !!hook[ending.event === 'task' ? 'tasks' : ending.event] &&
      (!hook.failuresOnly || ending.status === 'failed') &&
      (!hook.workspace?.trim() ||
        (ending.workspacePath !== null && same(hook.workspace.trim(), ending.workspacePath))),
  );
}

export function message(ending: Ending, t: T): Message {
  const seconds = ending.durationMs === null ? null : Math.round(ending.durationMs / 1000);
  const facts = [
    ...ending.facts,
    ...(ending.workspace ? [[t('fact.workspace'), ending.workspace] as [string, string]] : []),
    ...(seconds === null
      ? []
      : [[t('fact.duration'), t('seconds', { seconds })] as [string, string]]),
  ];
  return {
    level:
      ending.status === 'failed' ? 'error' : ending.status === 'succeeded' ? 'success' : 'info',
    title: t(`title.${ending.event}.${ending.status}`, { what: ending.what }),
    text: '',
    facts: facts.map(([name, value]) => ({ name, value })),
    link: '',
    linkText: '',
    source: 'Baku',
    context: {
      event: ending.event,
      status: ending.status,
      workspace: ending.workspace,
      durationMs: ending.durationMs,
    },
  };
}

export const buildEnding = (data: EventMap['build.finished'], t: T): Ending => ({
  event: 'build',
  status: data.status === 'cancelled' ? 'stopped' : data.status,
  what: data.target || data.workspace,
  workspace: data.workspace,
  workspacePath: data.workspacePath ?? null,
  durationMs: data.durationMs,
  facts: [
    [t('fact.errors'), String(data.errors)],
    [t('fact.warnings'), String(data.warnings)],
  ],
});

export const testsEnding = (data: EventMap['tests.finished'], t: T): Ending => ({
  event: 'tests',
  status: data.cancelled ? 'stopped' : data.failed > 0 ? 'failed' : 'succeeded',
  what: data.workspace,
  workspace: data.workspace,
  workspacePath: data.workspacePath ?? null,
  durationMs: data.durationMs,
  facts: [
    [
      t('fact.tests'),
      t('testCounts', { passed: data.passed, failed: data.failed, skipped: data.skipped }),
    ],
  ],
});

export const debugEnding = (data: EventMap['debug.finished']): Ending => ({
  event: 'debug',
  status: 'stopped',
  what: data.name || data.target,
  workspace: data.workspace,
  workspacePath: data.workspacePath ?? null,
  durationMs: null,
  facts: [],
});

/** The end of a task (issue #74): failed on a non-zero exit code, stopped without one. */
export const taskEnding = (data: EventMap['task.finished'], t: T): Ending => ({
  event: 'task',
  status: data.exitCode === null ? 'stopped' : data.exitCode === 0 ? 'succeeded' : 'failed',
  what: data.label,
  workspace: data.workspace,
  workspacePath: data.workspacePath ?? null,
  durationMs: null,
  facts: data.exitCode === null ? [] : [[t('fact.exitCode'), String(data.exitCode)]],
});

export function activate(baku: Baku) {
  const { t } = baku.l10n;
  const webhooks = service(baku, 'webhooks');
  const hooks = () => listSetting<Hook>(baku, 'hooks');

  async function send(hook: Hook, body: Message) {
    return webhooks<{ status: number }>('send', { hook: hook.id, message: body });
  }

  async function notify(ending: Ending) {
    for (const hook of targets(hooks(), ending)) {
      try {
        const { status } = await send(hook, message(ending, t));
        if (status >= 400)
          await baku.window.showMessage('warning', t('refused', { name: hook.name ?? '', status }));
      } catch (e) {
        const error = codeOf(e);
        await baku.window.showMessage(
          'warning',
          t('failed', { name: hook.name ?? '' }),
          error ? [error.code, error.subject, error.detail].filter(Boolean).join(': ') : String(e),
        );
      }
    }
  }

  baku.events.on('build.finished', (data) => void notify(buildEnding(data, t)));
  baku.events.on('tests.finished', (data) => void notify(testsEnding(data, t)));
  baku.events.on('debug.finished', (data) => void notify(debugEnding(data)));
  baku.events.on('task.finished', (data) => void notify(taskEnding(data, t)));

  baku.commands.register('test', async () => {
    const all = hooks();
    if (!all.length) return baku.window.showMessage('info', t('noHook'));
    const id = await baku.window.pick(
      all.map((hook) => ({
        id: hook.id,
        label: hook.name || hook.id,
        description: [t(`service.${hook.service ?? 'teams'}`), hook.workspace]
          .filter(Boolean)
          .join(' · '),
      })),
      { title: t('testTitle') },
    );
    const hook = all.find((h) => h.id === id);
    if (!hook) return;
    const { status } = await send(hook, {
      ...message(
        {
          event: 'build',
          status: 'succeeded',
          what: hook.name || hook.id,
          workspace: '',
          workspacePath: null,
          durationMs: null,
          facts: [],
        },
        t,
      ),
      title: t('testMessage', { name: hook.name || hook.id }),
      level: 'info',
    });
    await baku.window.showMessage(
      status < 400 ? 'success' : 'warning',
      status < 400 ? t('delivered', { status }) : t('refused', { name: hook.name ?? '', status }),
    );
  });
}

export default definePlugin({ activate });
