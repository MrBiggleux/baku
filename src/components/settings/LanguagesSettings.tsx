// Settings › Languages and files (issue #72): the JSON schemas of the SchemaStore, the decompiled
// sources and SourceLink downloads (issue #78), the formatter
// of each language (automatic, language server, the workspace's Prettier, `dotnet format`), and
// the exclusions of the explorer, the search and Go to file: the user's own, then those of the
// workspace of the active tab (its `.baku/settings.json`, shared with the team through Git),
// with the workspace's AI exclusions.
import { useT } from '../../i18n';
import {
  FORMATTER_GROUP_IDS,
  FORMATTER_GROUPS,
  type FormatterChoice,
  type FormatterGroup,
} from '../../lib/formatters';
import { EMPTY_WORKSPACE_SETTINGS } from '../../lib/workspaceSettings';
import { useLanguages } from '../../store/languages';
import { useWorkspace } from '../../store/workspace';
import { useWorkspaceSettings } from '../../store/workspaceSettings';
import { Select } from '../Select';
import { Setting, Switch } from '../ui';
import { PatternList } from './PatternList';

export function LanguagesSettings() {
  const t = useT();
  const formatters = useLanguages((s) => s.formatters);
  const style = useLanguages((s) => s.dotnetFormatStyle);
  const schemas = useLanguages((s) => s.schemaDownloads);
  const exclusions = useLanguages((s) => s.exclusions);
  const decompiled = useLanguages((s) => s.decompiledSources);
  const sourceLink = useLanguages((s) => s.sourceLinkDownloads);
  const set = useLanguages((s) => s.set);
  const choose = (group: FormatterGroup, choice: FormatterChoice) =>
    set({ formatters: { ...formatters, [group]: choice } });

  return (
    <div className="settings-section languages-settings">
      <h3>{t('languages.servers.title')}</h3>
      <Setting title={t('languages.servers.schemas')} desc={t('languages.servers.schemasDesc')}>
        <Switch
          label={t('languages.servers.schemas')}
          on={schemas}
          onChange={(on) => set({ schemaDownloads: on })}
        />
      </Setting>
      {/* Documents of assemblies (issue #78): decompiled C#, SourceLink downloads (opt-in). */}
      <Setting
        title={t('decompiled.settings.decompiled')}
        desc={t('decompiled.settings.decompiledDesc')}
      >
        <Switch
          label={t('decompiled.settings.decompiled')}
          on={decompiled}
          onChange={(on) => set({ decompiledSources: on })}
        />
      </Setting>
      <Setting
        title={t('decompiled.settings.sourceLink')}
        desc={t('decompiled.settings.sourceLinkDesc')}
      >
        <Switch
          label={t('decompiled.settings.sourceLink')}
          on={sourceLink}
          onChange={(on) => set({ sourceLinkDownloads: on })}
        />
      </Setting>

      <h3>{t('languages.formatters.title')}</h3>
      <p className="section-desc">{t('languages.formatters.hint')}</p>
      {FORMATTER_GROUP_IDS.map((group) => (
        <Setting key={group} title={t(`languages.groups.${group}`)}>
          <Select<FormatterChoice>
            className="settings-select"
            aria-label={t('languages.formatters.of', { language: t(`languages.groups.${group}`) })}
            value={formatters[group]}
            options={FORMATTER_GROUPS[group].choices.map((choice) => ({
              value: choice,
              label: t(`languages.formatters.choices.${choice}`),
            }))}
            onChange={(choice) => choose(group, choice)}
          />
        </Setting>
      ))}
      <Setting
        title={t('languages.formatters.dotnetStyle')}
        desc={t('languages.formatters.dotnetStyleDesc')}
      >
        <Switch
          label={t('languages.formatters.dotnetStyle')}
          on={style}
          onChange={(on) => set({ dotnetFormatStyle: on })}
        />
      </Setting>

      <h3>{t('languages.exclusions.title')}</h3>
      <PatternList
        label={t('languages.exclusions.user')}
        help={t('languages.exclusions.help')}
        value={exclusions}
        placeholder={'dist/\n*.min.js\n**/generated/**'}
        onChange={(patterns) => set({ exclusions: patterns })}
      />
      <WorkspaceExclusions />
    </div>
  );
}

/** The lists of the active tab's workspace, written into its `.baku/settings.json`. */
function WorkspaceExclusions() {
  const t = useT();
  const workspace = useWorkspace((s) => s.tabs.find((tab) => tab.id === s.activeId)?.workspace);
  const root = workspace?.root;
  const settings = useWorkspaceSettings((s) => (root ? s.roots[root] : undefined));
  if (!workspace || !root)
    return <p className="section-desc">{t('languages.exclusions.noWorkspace')}</p>;
  const current = settings ?? EMPTY_WORKSPACE_SETTINGS;
  const save = (patch: Partial<typeof current>) =>
    void useWorkspaceSettings.getState().save(root, { ...current, ...patch });
  return (
    <>
      <PatternList
        label={t('languages.exclusions.workspace', { name: workspace.name })}
        help={t('languages.exclusions.workspaceHelp')}
        value={current.filesExclude}
        onChange={(patterns) => save({ filesExclude: patterns })}
      />
      <PatternList
        label={t('languages.exclusions.workspaceAi', { name: workspace.name })}
        help={t('languages.exclusions.workspaceAiHelp')}
        value={current.aiExclude}
        onChange={(patterns) => save({ aiExclude: patterns })}
      />
    </>
  );
}
