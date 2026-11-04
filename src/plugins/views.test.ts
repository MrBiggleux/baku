import { beforeEach, describe, expect, it } from 'vitest';
import { useToasts } from '../store/toasts';
import { usePlugins } from './store';
import type { PluginInfo } from './types';
import { activeViews, introduceViews, viewsOf } from './views';

const jira = (active: boolean) =>
  ({
    manifest: {
      id: 'baku.jira',
      name: '%name%',
      version: '1.0.0',
      license: 'MIT',
      engines: { baku: '>=0.1.0', api: '^1.1.0' },
      activationEvents: ['onView:issues'],
      contributes: { views: [{ id: 'issues', title: '%view.issues%', kind: 'tree' }] },
    },
    source: 'builtin',
    dir: '',
    enabled: active,
    workspaceEnabled: null,
    active,
    approved: {},
    needsApproval: false,
    settings: {},
    locales: { en: { name: 'Jira', 'view.issues': 'Issues' }, fr: { 'view.issues': 'Tickets' } },
  }) as PluginInfo;

// The tests run without a DOM: a small local storage for the "once" of the introduction.
const stored = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    clear: () => stored.clear(),
  },
});

describe('views of the plugins', () => {
  beforeEach(() => {
    localStorage.clear();
    useToasts.setState({ toasts: [] });
  });

  it('lists the views of the active plugins with their plugin', () => {
    expect(viewsOf(jira(true), 'fr')).toEqual([
      {
        key: 'baku.jira\nissues',
        pluginId: 'baku.jira',
        view: 'issues',
        label: 'Jira · Tickets',
        title: 'Tickets',
      },
    ]);
    expect(activeViews([jira(false)], 'en')).toEqual([]);
  });

  it('opens the first view of a plugin once, with a toast to come back to it', () => {
    introduceViews(jira(true), 'en');
    expect(usePlugins.getState().reveal).toMatchObject({ pluginId: 'baku.jira', view: 'issues' });
    const toast = useToasts.getState().toasts.at(-1);
    expect(toast?.action?.label).toBeTruthy();
    const n = usePlugins.getState().reveal?.n;
    toast?.action?.run();
    expect(usePlugins.getState().reveal?.n).toBe((n ?? 0) + 1);
    // Enabled again later: not introduced twice.
    useToasts.setState({ toasts: [] });
    introduceViews(jira(true), 'en');
    expect(useToasts.getState().toasts).toEqual([]);
    // A disabled plugin is never introduced.
    localStorage.clear();
    introduceViews(jira(false), 'en');
    expect(useToasts.getState().toasts).toEqual([]);
  });
});
