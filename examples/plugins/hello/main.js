// Sample plugin of Baku (docs/plugins.md): a command, a setting, a status item, an output
// channel, a tree view with Markdown details, and an event of Baku. It asks for no permission:
// it reaches nothing outside its worker. Plain JavaScript without a build step, so it calls the
// worker's global `definePlugin`; a bundled plugin imports it from `@baku/plugin-api` instead.

/** @typedef {import('@baku/plugin-api').Baku} Baku */

/** Greetings of this session. */
const greeted = [];

definePlugin({
  /** @param {Baku} baku */
  activate(baku) {
    const t = baku.l10n.t;
    const showCount = () =>
      baku.status.set('count', {
        text: t('status.text', { count: greeted.length }),
        tooltip: t('command.greet'),
        icon: 'sparkles',
        command: 'greet',
      });
    showCount();

    baku.commands.register('greet', async () => {
      const greeting = baku.settings.get('greeting') || 'Hello';
      const workspace = await baku.workspace.current();
      const text = `${greeting}, ${workspace ? workspace.name : t('world')}!`;
      greeted.push({ text, time: new Date().toLocaleTimeString(baku.l10n.language) });
      baku.output.append(text);
      showCount();
      baku.views.refresh('greetings');
      await baku.window.showMessage('success', text);
      return text;
    });

    baku.views.register('greetings', {
      data: () => ({
        kind: 'tree',
        message: greeted.length ? undefined : t('view.empty'),
        items: greeted.map((g, i) => ({
          id: String(i),
          label: g.text,
          description: g.time,
          icon: 'star',
          detail: true,
        })),
      }),
      detail: (id) => {
        const g = greeted[Number(id)];
        return g ? `### ${g.text}\n\n${t('view.detail', { time: g.time })}` : null;
      },
    });

    baku.events.on('build.finished', (build) =>
      baku.output.append(t('build', { target: build.target, status: build.status })),
    );
  },
});
