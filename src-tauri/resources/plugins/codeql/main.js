// Built-in CodeQL plugin of Baku (issue #52, ADR 0010): drives the CodeQL CLI the user installed
// and licensed (never bundled nor downloaded by Baku), with the same API as any plugin.
//
// - The command lines come from the core's `codeql` service (the Bestiaire kit's
//   `bestiaire-analysis`): where the CLI is (`cliPath` setting, PATH, `gh codeql`), the
//   database in the plugin's cache (per workspace and language), the suites and packs.
// - The CLI runs through `processes.run` (the `processes` permission, the Output panel, Stop,
//   kill tree), the SARIF is read by the core's `sarif` service (rules, code flows).
// - GitHub code scanning alerts come from the core's `github` service (the kit's connector,
//   with the account of the GitHub integration or the plugin's own token).
//
// Worker module without imports: `definePlugin` is a global of the worker.

definePlugin({
  activate(baku) {
    const t = baku.l10n.t;
    const setting = (key) => baku.settings.get(key);
    const codeql = (method, params, token) =>
      baku.services.call('codeql', method, params ?? {}, token);

    /** The CLI found (`{ program, prefix, path, via }`) and its version, once per activation. */
    let cli = null;
    let version = null;
    /** The run in progress (one at a time): its cancellation source. */
    let running = null;
    let lastCount = null;

    const languageName = (language) => t(`language.${language}`);

    function showStatus(text, tone, tooltip) {
      baku.status.set('codeql', {
        text,
        tone,
        icon: 'shield',
        tooltip: tooltip ?? (running ? t('command.cancel') : t('command.analyze')),
        command: running ? 'cancel' : 'analyze',
      });
    }

    function idle() {
      const name = version ? `CodeQL ${version.text}` : 'CodeQL';
      if (lastCount === null) showStatus(name, 'neutral');
      else
        showStatus(
          t('status.findings', { name, count: lastCount }),
          lastCount ? 'warning' : 'success',
        );
    }

    const cancelled = (e, token) => token?.cancelled || e?.code === 'cancelled';
    /** An error the plugin has shown itself. */
    const quiet = (code, subject, detail) => ({ code, subject, detail, quiet: true });

    /** Runs `work` alone, cancellable from the status item, the palette or the Output panel. */
    async function exclusive(work) {
      if (running) {
        await baku.window.showMessage('warning', t('busy'));
        return;
      }
      running = baku.cancellation.source();
      const token = running.token;
      let failed = false;
      // One command, one output: its steps keep the lines of the previous ones.
      baku.output.clear();
      try {
        await work(token);
      } catch (e) {
        if (cancelled(e, token)) {
          baku.output.append(t('cancelled'));
          await baku.window.showMessage('info', t('cancelled'));
        } else {
          failed = true;
          // Already told to the user (a message of the plugin): not reported twice.
          if (!e?.quiet) throw e;
        }
      } finally {
        running = null;
        if (failed) showStatus(t('status.failed'), 'danger');
        else idle();
      }
    }

    /** Runs a command line of the `codeql` service; a failure stops the work. */
    async function run(command, label, token, extra) {
      const result = await baku.processes.run(
        {
          program: command.program,
          args: command.args,
          cwd: '${cache}',
          label,
          keepOutput: true,
          ...extra,
        },
        token,
      );
      if (token.cancelled || result.killed) throw { code: 'cancelled', subject: label };
      if (result.exitCode !== 0) {
        await baku.window.showMessage('error', t('failed', { step: label }));
        throw quiet('plugin-error', label, `exit ${result.exitCode}`);
      }
      return result;
    }

    /** Finds the CLI and checks it answers (`codeql version`). */
    async function locate(token) {
      if (cli && version) return cli;
      try {
        cli = await codeql('locate', {}, token);
      } catch (e) {
        if (e?.code === 'not-found') {
          await baku.window.showMessage(
            'error',
            e.subject === 'cliPath' ? t('error.cliPath') : t('error.noCli'),
            t('error.noCliDetail'),
          );
          throw quiet(e.code, e.subject);
        }
        throw e;
      }
      const command = await codeql('version', { cli }, token);
      const result = await run(command, t('run.version'), token, { capture: true });
      version = await codeql('parseVersion', { output: result.output ?? '' }, token);
      baku.output.append(
        t('found', { version: version.text, path: cli.path, via: t(`via.${cli.via}`) }),
      );
      return cli;
    }

    /** Languages to analyse: the setting, else those of the workspace. */
    async function languages(token) {
      const choice = setting('languages') ?? 'auto';
      if (choice === 'both') return ['csharp', 'javascript-typescript'];
      if (choice !== 'auto') return [choice];
      const found = await codeql('detectLanguages', {}, token);
      if (!found.length) {
        await baku.window.showMessage('warning', t('error.noLanguage'));
        throw quiet('not-found', 'languages');
      }
      return found;
    }

    async function createDatabase(language, token) {
      const command = await codeql(
        'createDatabase',
        {
          cli,
          language,
          buildMode: language === 'csharp' ? (setting('csharpBuildMode') ?? 'none') : 'none',
          command: setting('buildCommand') || undefined,
          threads: Number(setting('threads') ?? 0),
        },
        token,
      );
      showStatus(t('status.creating', { language: languageName(language) }), 'info');
      await run(command, t('run.create', { language: languageName(language) }), token);
    }

    async function createDatabases(token) {
      await locate(token);
      for (const language of await languages(token)) await createDatabase(language, token);
      await baku.window.showMessage('success', t('databasesDone'));
    }

    /** Files changed in the working tree (and since `baseRef`), relative to the workspace. */
    async function changedFiles(token) {
      const git = async (args) => {
        const result = await baku.processes.run(
          { program: 'git', args, label: `git ${args[0]}`, capture: true, keepOutput: true },
          token,
        );
        if (token.cancelled) throw { code: 'cancelled', subject: 'git' };
        if (result.exitCode !== 0) throw { code: 'plugin-error', subject: `git ${args.join(' ')}` };
        return (result.output ?? '').split('\n').map((l) => l.trim());
      };
      const files = new Set();
      const add = (lines) => lines.filter(Boolean).forEach((f) => files.add(f));
      add(await git(['diff', '--name-only', '--relative', 'HEAD']));
      add(await git(['ls-files', '--others', '--exclude-standard']));
      const base = setting('baseRef');
      if (base) add(await git(['diff', '--name-only', '--relative', `${base}...HEAD`]));
      return [...files];
    }

    /** Analyses each language (creating a missing database first), then publishes. */
    async function analyze(token, onlyPaths) {
      await locate(token);
      const rules = new Map();
      const findings = [];
      const packs = setting('packs') ? [setting('packs')] : [];
      for (const language of await languages(token)) {
        const params = {
          cli,
          language,
          suite: setting('suite'),
          packs,
          threads: Number(setting('threads') ?? 0),
        };
        let command;
        try {
          command = await codeql('analyze', params, token);
        } catch (e) {
          if (e?.code !== 'not-found') throw e;
          // No database yet for this language.
          await createDatabase(language, token);
          command = await codeql('analyze', params, token);
        }
        showStatus(t('status.analyzing', { language: languageName(language) }), 'info');
        await run(command, t('run.analyze', { language: languageName(language) }), token);
        const batch = await baku.services.call(
          'sarif',
          'read',
          { path: command.sarif, area: 'cache', ...(onlyPaths ? { onlyPaths } : {}) },
          token,
        );
        for (const rule of batch.rules) if (!rules.has(rule.id)) rules.set(rule.id, rule);
        // Ids unique across the languages.
        for (const finding of batch.findings)
          findings.push({ ...finding, id: `${language}:${finding.id}` });
        baku.output.append(
          t('analysisDone', { language: languageName(language), count: batch.findings.length }),
        );
      }
      await baku.findings.set('local', { rules: [...rules.values()], findings });
      lastCount = findings.length;
      await baku.window.showMessage(
        findings.length ? 'warning' : 'success',
        onlyPaths
          ? t('doneChanged', { count: findings.length, files: onlyPaths.length })
          : t('done', { count: findings.length }),
      );
    }

    /* ── GitHub code scanning alerts ─────────────────────────────────────── */

    async function alerts(token) {
      showStatus(t('status.alerts'), 'info');
      const batch = await baku.services.call('github', 'alerts', { state: 'open' }, token);
      await baku.findings.set('github', { rules: batch.rules, findings: batch.findings });
      baku.output.append(
        t('alertsDone', {
          count: batch.findings.length,
          repo: batch.repo,
          ref: batch.ref ?? t('defaultBranch'),
        }),
      );
      await baku.window.showMessage(
        'info',
        t('alertsDone', {
          count: batch.findings.length,
          repo: batch.repo,
          ref: batch.ref ?? t('defaultBranch'),
        }),
      );
    }

    async function updateAlert(finding, state, reason) {
      const number = Number(finding.fingerprints?.githubAlert ?? finding.id.replace(/^gh-/, ''));
      const confirmed = await baku.window.confirm(
        t(state === 'open' ? 'confirm.reopen' : 'confirm.dismiss', { number }),
        `${finding.ruleId} · ${finding.message}`,
        t(state === 'open' ? 'action.reopen' : `action.${reason}`),
      );
      if (!confirmed) return;
      await baku.services.call('github', 'update', { number, state, reason });
      await baku.window.showMessage('success', t('alertUpdated', { number }));
      const source = baku.cancellation.source();
      await alerts(source.token);
      idle();
    }

    baku.findings.onAction('dismissFalsePositive', (f) =>
      updateAlert(f, 'dismissed', 'false-positive'),
    );
    baku.findings.onAction('dismissWontFix', (f) => updateAlert(f, 'dismissed', 'wont-fix'));
    baku.findings.onAction('dismissUsedInTests', (f) =>
      updateAlert(f, 'dismissed', 'used-in-tests'),
    );
    baku.findings.onAction('reopen', (f) => updateAlert(f, 'open'));

    /* ── Commands ────────────────────────────────────────────────────────── */

    baku.commands.register('createDatabase', () => exclusive(createDatabases));
    baku.commands.register('analyze', () => exclusive((token) => analyze(token)));
    baku.commands.register('analyzeChanged', () =>
      exclusive(async (token) => {
        const files = await changedFiles(token);
        if (!files.length) {
          await baku.window.showMessage('info', t('noChanges'));
          return;
        }
        baku.output.append(t('changedFiles', { count: files.length }));
        await analyze(token, files);
      }),
    );
    baku.commands.register('alerts', () => exclusive(alerts));
    baku.commands.register('cancel', () => {
      if (running) running.cancel();
    });
    baku.commands.register('showCli', () =>
      exclusive(async (token) => {
        cli = null;
        version = null;
        await locate(token);
        baku.output.show();
        await baku.window.showMessage(
          'info',
          t('found', { version: version.text, path: cli.path, via: t(`via.${cli.via}`) }),
        );
      }),
    );

    // After a successful build of the workspace, when the user asked for it.
    baku.events.on('build.finished', (build) => {
      if (setting('analyzeAfterBuild') && build.status === 'succeeded' && !running)
        exclusive((token) => analyze(token)).catch((e) =>
          baku.output.append(t('failed', { step: e?.subject ?? 'CodeQL' })),
        );
    });

    idle();
  },
});
