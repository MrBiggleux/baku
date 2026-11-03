// Demo engine: worker module of the fake analysis plugin (`baku.demo-analysis`, demoPlugins.ts),
// run in a real Web Worker like any plugin. It drives a fake analyzer program, reads its SARIF
// report through the core's `sarif` service, publishes the findings, offers an action on them,
// and recognises issue keys (`SHOP-42`) in the editor: what CodeQL, SonarQube and the
// connectors do for real (issues #49, #52).

definePlugin({
  activate(baku) {
    const t = baku.l10n.t;
    const showStatus = (count) =>
      baku.status.set('findings', {
        text: t('status', { count }),
        tooltip: t('command.analyze'),
        icon: 'shield',
        tone: count ? 'warning' : 'success',
        command: 'analyze',
      });

    baku.commands.register('analyze', async () => {
      const run = await baku.processes.run({
        program: 'demo-analyzer',
        args: ['analyze', '--format', 'sarif', '--output', 'results.sarif'],
        cwd: '${cache}',
        label: t('run'),
      });
      if (run.exitCode !== 0) {
        await baku.window.showMessage('error', t('failed'));
        return;
      }
      const batch = await baku.services.call('sarif', 'read', {
        path: 'results.sarif',
        area: 'cache',
      });
      await baku.findings.set('analysis', batch);
      showStatus(batch.findings.length);
      await baku.window.showMessage('success', t('done', { count: batch.findings.length }));
    });

    baku.findings.onAction('report', async (finding) => {
      baku.output.append(t('reported', { rule: finding.ruleId, id: finding.id }));
      await baku.window.showMessage(
        'info',
        t('reported', { rule: finding.ruleId, id: finding.id }),
      );
    });

    baku.editor.onHover(
      'ticket',
      (key) => `**${key}** · ${t('ticket.title')}\n\n${t('ticket.body')}`,
    );
    baku.editor.onLink('ticket', (key) => {
      const server = baku.settings.get('server');
      return server ? { url: `${String(server).replace(/\/$/, '')}/browse/${key}` } : null;
    });
  },
});
