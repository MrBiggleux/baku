// Built-in SonarQube plugin of Baku (issue #52, ADR 0010): issues, security hotspots and the
// quality gate of SonarQube or SonarCloud, and analyses run with the scanners the user
// installed (never bundled nor downloaded by Baku), with the same API as any plugin.
//
// Everything that talks to the server or builds a command line is the core's `sonar` service
// (the Bestiaire kit's `bestiaire-analysis`): the token stays in the keychain and is put into
// the requests (and into `SONAR_TOKEN` for the scanners) by the core; this worker never sees
// it. The scanners run through `processes.run` (the Output panel, Stop, kill tree).
//
// Worker module without imports: `definePlugin` is a global of the worker.

definePlugin({
  activate(baku) {
    const t = baku.l10n.t;
    const setting = (key) => baku.settings.get(key);
    const sonar = (method, params, token) =>
      baku.services.call('sonar', method, params ?? {}, token);

    /** Last answer of `sonar.findings` (gate of the view, dashboard address). */
    let last = null;
    let running = null;

    const TONES = { ok: 'success', warn: 'warning', error: 'danger', none: 'neutral' };

    function showGate() {
      const status = last?.gate?.status ?? 'none';
      baku.status.set('gate', {
        text: running ? t('status.running') : t('status.gate', { gate: t(`gate.${status}`) }),
        tone: running ? 'info' : TONES[status],
        icon: 'shield',
        tooltip: running
          ? t('command.cancel')
          : last
            ? t('status.tooltip', { project: last.project, target: targetText(last) })
            : t('command.refresh'),
        command: running ? 'cancel' : 'refresh',
      });
    }

    const targetText = (answer) =>
      answer.target?.pullRequest
        ? t('target.pullRequest', { id: answer.target.pullRequest })
        : answer.target?.branch
          ? t('target.branch', { branch: answer.target.branch })
          : t('target.main');

    const metric = (key) => {
      const text = t(`metric.${key}`);
      return text === `metric.${key}` ? key : text;
    };

    /** The gate as Markdown, for the Plugin views panel. */
    function gateMarkdown() {
      if (!last) return t('gate.notLoaded');
      const gate = last.gate;
      const lines = [
        `## ${t('view.gate')}: ${t(`gate.${gate.status}`)}`,
        '',
        `${last.project} · ${targetText(last)}`,
        '',
      ];
      if (gate.conditions.length) {
        lines.push(`| ${t('gate.metric')} | ${t('gate.value')} | ${t('gate.threshold')} | |`);
        lines.push('| --- | --- | --- | --- |');
        for (const c of gate.conditions)
          lines.push(
            `| ${metric(c.metricKey)} | ${c.actualValue ?? '—'} | ${c.comparator === 'LT' ? '≥' : '≤'} ${c.errorThreshold ?? '—'} | ${t(`gate.${c.status}`)} |`,
          );
      }
      lines.push(
        '',
        t('gate.counts', { issues: last.issues.total, hotspots: last.hotspots.total }),
      );
      if (last.fallback) lines.push('', t('fallback'));
      if (last.dashboard) lines.push('', `[${t('command.dashboard')}](${last.dashboard})`);
      return lines.join('\n');
    }

    baku.views.register('gate', { data: () => ({ kind: 'markdown', markdown: gateMarkdown() }) });

    async function refresh(token) {
      const answer = await sonar('findings', {}, token);
      last = answer;
      await baku.findings.set('issues', answer.issues);
      await baku.findings.set('hotspots', answer.hotspots);
      baku.views.refresh('gate');
      const summary = t('loaded', {
        issues: answer.issues.total,
        hotspots: answer.hotspots.total,
        gate: t(`gate.${answer.gate.status}`),
        project: answer.project,
        target: targetText(answer),
      });
      baku.output.append(summary);
      if (answer.fallback) baku.output.append(t('fallback'));
      if (answer.issues.truncated) baku.output.append(t('truncated'));
      return summary;
    }

    async function exclusive(work) {
      if (running) {
        await baku.window.showMessage('warning', t('busy'));
        return;
      }
      running = baku.cancellation.source();
      const token = running.token;
      showGate();
      // One command, one output: its steps keep the lines of the previous ones.
      baku.output.clear();
      try {
        await work(token);
      } catch (e) {
        if (token.cancelled || e?.code === 'cancelled') {
          baku.output.append(t('cancelled'));
          await baku.window.showMessage('info', t('cancelled'));
        } else if (!e?.quiet) throw e;
      } finally {
        running = null;
        showGate();
      }
    }

    /** Runs a scanner step given by the `sonar` service. */
    async function step(command, label, token) {
      const result = await baku.processes.run(
        {
          program: command.program,
          args: command.args,
          secretEnv: command.secretEnv,
          label,
          keepOutput: true,
          profile: command.program === 'dotnet' ? 'dotnet-build' : undefined,
        },
        token,
      );
      if (token.cancelled || result.killed) throw { code: 'cancelled', subject: label };
      if (result.exitCode !== 0) {
        await baku.window.showMessage('error', t('failed', { step: label }));
        throw { code: 'plugin-error', subject: label, quiet: true };
      }
    }

    async function analyze(token) {
      const scanner = await sonar('scanner', {}, token);
      if (scanner === 'dotnet') {
        // The .NET scanner wraps a full build: begin, build, end. The plugin API has no way to
        // run Baku's own build, so `dotnet build` of the workspace runs as a process.
        await step(await sonar('begin', {}, token), 'dotnet sonarscanner begin', token);
        await step(await sonar('build', {}, token), 'dotnet build', token);
        await step(await sonar('end', {}, token), 'dotnet sonarscanner end', token);
      } else {
        await step(await sonar('cli', {}, token), 'sonar-scanner', token);
      }
      baku.output.append(t('waiting'));
      const done = await sonar('waitTask', { timeoutMs: 30 * 60 * 1000 }, token);
      if (done.task.status !== 'success') {
        await baku.window.showMessage(
          'error',
          t('taskFailed', { status: done.task.status }),
          done.task.errorMessage,
        );
        return;
      }
      const summary = await refresh(token);
      await baku.window.showMessage(
        done.gate?.status === 'error' ? 'warning' : 'success',
        t('analyzed', { gate: t(`gate.${done.gate?.status ?? last?.gate?.status ?? 'none'}`) }),
        summary,
      );
    }

    /* ── Actions on findings (writes on the server, confirmed first) ─────── */

    async function act(finding, title, label, write) {
      const ok = await baku.window.confirm(title, `${finding.ruleId} · ${finding.message}`, label);
      if (!ok) return;
      const result = await write();
      await baku.window.showMessage('success', t('updated', { key: finding.id }));
      await exclusive(refresh);
      return result;
    }

    baku.findings.onAction('accept', (f) =>
      act(f, t('confirm.accept'), t('action.accept'), () =>
        sonar('transition', { issue: f.id, transition: 'accept' }),
      ),
    );
    baku.findings.onAction('falsePositive', (f) =>
      act(f, t('confirm.falsePositive'), t('action.falsePositive'), () =>
        sonar('transition', { issue: f.id, transition: 'falsePositive' }),
      ),
    );
    baku.findings.onAction('assign', async (f) => {
      const done = await sonar('assign', { issue: f.id });
      await baku.window.showMessage('success', t('assigned', { key: f.id, who: done.assignee }));
      await exclusive(refresh);
    });
    for (const [action, resolution] of [
      ['hotspotSafe', 'safe'],
      ['hotspotFixed', 'fixed'],
      ['hotspotAcknowledged', 'acknowledged'],
    ])
      baku.findings.onAction(action, (f) =>
        act(f, t('confirm.hotspot'), t(`action.${action}`), () =>
          sonar('reviewHotspot', { hotspot: f.id, resolution }),
        ),
      );

    /* ── Commands ────────────────────────────────────────────────────────── */

    baku.commands.register('refresh', () =>
      exclusive(async (token) => {
        const summary = await refresh(token);
        await baku.window.showMessage('info', summary);
      }),
    );
    baku.commands.register('analyze', () => exclusive(analyze));
    baku.commands.register('cancel', () => running?.cancel());
    baku.commands.register('test', () =>
      exclusive(async (token) => {
        const answer = await sonar('test', {}, token);
        await baku.window.showMessage(
          answer.valid ? 'success' : 'warning',
          answer.valid
            ? t('test.ok', { server: answer.server, version: answer.version ?? '?' })
            : t('test.anonymous', { server: answer.server }),
          answer.project ? t('test.project', { project: answer.project }) : t('test.noProject'),
        );
      }),
    );
    baku.commands.register('dashboard', async () => {
      if (!last) await exclusive(refresh);
      if (last?.dashboard) await baku.window.openUrl(last.dashboard);
    });

    baku.events.on('build.finished', (build) => {
      if (setting('refreshAfterBuild') && build.status === 'succeeded' && !running)
        exclusive(refresh).catch(() => {});
    });

    showGate();
  },
});
