import { describe, expect, it } from 'vitest';
import type { PluginManifest } from '@baku/plugin-api';
import {
  activationValues,
  addedPermissions,
  hostAllowed,
  languageOfPath,
  manifestText,
  newItemId,
  permissionLines,
  pluginMessages,
  secretAllowed,
  settingValues,
} from './model';
import { outputLines } from './manager';
import { pluginMarkdownHtml } from './ui/markdownHtml';
import type { PluginInfo } from './types';

const manifest: PluginManifest = {
  id: 'acme.lint',
  name: '%name%',
  version: '1.0.0',
  license: 'MIT',
  engines: { baku: '>=0.1.0', api: '^1.0.0' },
  main: 'main.js',
  activationEvents: ['onLanguage:csharp', 'workspaceContains:sonar-project.properties'],
  permissions: {
    processes: ['codeql'],
    network: ['api.github.com', '*.atlassian.net', 'setting:server'],
    workspace: 'read',
    findings: true,
  },
};

const info = (patch: Partial<PluginInfo> = {}): PluginInfo => ({
  manifest,
  source: 'user',
  dir: '/p',
  enabled: false,
  workspaceEnabled: null,
  active: false,
  approved: null,
  needsApproval: true,
  settings: {},
  locales: { en: { name: 'Lint', only: 'English' }, fr: { name: 'Analyse' } },
  ...patch,
});

describe('plugin model', () => {
  it('translates the manifest with the plugin’s own texts, English as the fallback', () => {
    expect(manifestText(info(), '%name%', 'fr')).toBe('Analyse');
    expect(manifestText(info(), '%only%', 'fr')).toBe('English');
    expect(manifestText(info(), '%missing%', 'fr')).toBe('missing');
    expect(manifestText(info(), 'Plain text', 'sr')).toBe('Plain text');
    expect(pluginMessages(info(), 'fr')).toEqual({ name: 'Analyse', only: 'English' });
  });

  it('reads activation events and document languages', () => {
    expect(activationValues(manifest, 'onLanguage')).toEqual(['csharp']);
    expect(activationValues(manifest, 'workspaceContains')).toEqual(['sonar-project.properties']);
    expect(languageOfPath('src/App/Program.cs')).toBe('csharp');
    expect(languageOfPath('src/app/app.component.ts')).toBe('typescript');
    expect(languageOfPath('Makefile')).toBeNull();
  });

  it('knows the allowed hosts (openUrl asks for the others)', () => {
    const approved = manifest.permissions!;
    const settings = { server: 'http://sonar.lan:9000' };
    expect(hostAllowed(approved, 'https://api.github.com/x', settings)).toBe(true);
    expect(hostAllowed(approved, 'https://acme.atlassian.net/browse/X-1', settings)).toBe(true);
    expect(hostAllowed(approved, 'http://sonar.lan:9000/dashboard', settings)).toBe(true);
    expect(hostAllowed(approved, 'https://atlassian.net.evil.dev/', settings)).toBe(false);
    expect(hostAllowed(null, 'https://api.github.com/', settings)).toBe(false);
  });

  it('reads list settings: hosts of their items, secrets of their fields (API 1.1)', () => {
    const settings = {
      sites: [
        { id: 'acme', baseUrl: 'https://acme.atlassian.net' },
        { id: 'dc', baseUrl: 'http://jira.lan:8080' },
      ],
    };
    expect(settingValues(settings, 'sites.baseUrl')).toEqual([
      'https://acme.atlassian.net',
      'http://jira.lan:8080',
    ]);
    expect(settingValues(settings, 'sites.other')).toEqual([]);
    const permissions = { network: ['setting:sites.baseUrl'], secrets: ['sites.*.token'] };
    expect(hostAllowed(permissions, 'https://acme.atlassian.net/browse/X-1', settings)).toBe(true);
    expect(hostAllowed(permissions, 'https://evil.dev/', settings)).toBe(false);
    expect(secretAllowed(permissions, 'sites.acme.token')).toBe(true);
    expect(secretAllowed(permissions, 'sites.a.b.token')).toBe(false);
    expect(secretAllowed(permissions, 'token')).toBe(false);
    expect(newItemId()).toMatch(/^[a-z0-9][a-z0-9_-]{0,31}$/);
  });

  it('keeps only text and the decoded fields of output lines', () => {
    expect(
      outputLines([
        'plain',
        { text: 'e', level: 'error', file: 'a.cs', line: 3, column: 'x', code: 'CS1', html: '<b>' },
        { level: 'WARN' },
        42,
      ]),
    ).toEqual([
      { text: 'plain' },
      { text: 'e', level: 'ERROR', file: 'a.cs', line: 3, code: 'CS1' },
      { text: '', level: 'WARN' },
      { text: '' },
    ]);
    expect(outputLines('nope')).toEqual([]);
  });

  it('lists the permissions, and what an update adds', () => {
    expect(permissionLines(manifest).map((l) => l.kind)).toEqual([
      'processes',
      'network',
      'network',
      'networkSetting',
      'workspace',
      'findings',
    ]);
    const before = { ...manifest.permissions!, network: ['api.github.com'] };
    expect(addedPermissions(manifest, before)).toEqual([
      { kind: 'network', value: '*.atlassian.net' },
      { kind: 'networkSetting', value: 'server' },
    ]);
    expect(addedPermissions(manifest, manifest.permissions!)).toEqual([]);
  });

  it('renders a plugin’s Markdown without raw HTML, images or script links', () => {
    const html = pluginMarkdownHtml(
      '# Title\n\n<script>alert(1)</script> <img src=x onerror=alert(1)>\n\n![t](https://track.er/p.png) [x](javascript:alert(1)) [ok](https://example.org)',
    );
    expect(html).toContain('<h1>Title</h1>');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('href="https://example.org"');
  });

  it('renders the GitHub alerts and task lists of a plugin’s Markdown, still without raw HTML', () => {
    const html = pluginMarkdownHtml(
      '> [!NOTE]\n> <b>Keep</b> `pageSize`\n\n- [x] done\n- [ ] todo',
      {
        note: 'Note',
        tip: 'Tip',
        important: 'Important',
        warning: 'Warning',
        caution: 'Caution',
      },
    );
    expect(html).toContain('class="markdown-alert markdown-alert-note"');
    expect(html).toContain('<p class="markdown-alert-title">Note</p>');
    expect(html).toContain('&lt;b&gt;Keep&lt;/b&gt;');
    expect(html).toContain('task-list-item-checkbox" disabled checked');
  });
});
