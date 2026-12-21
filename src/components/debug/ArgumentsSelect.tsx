// Title bar, next to the launch profile: the arguments F5 and Ctrl+F5 pass to the startup
// project (the profile's, none, or one of its argument sets), and the editor of the sets.
import { useT } from '../../i18n';
import { argumentsKey, setChoice, type ArgumentChoice } from '../../lib/debug/argumentSets';
import type { StartupProject } from '../../lib/debug/launch';
import type { LaunchProfile, Workspace } from '../../lib/types';
import { useArgumentSets, useProjectArguments } from '../../store/argumentSets';
import { Select } from '../Select';

/** Item of the list that opens the editor of the sets. */
const EDIT = '\u0000edit';

export function ArgumentsSelect({
  tabId,
  workspace,
  startup,
  profile,
}: {
  tabId: string;
  workspace: Workspace;
  startup: StartupProject;
  profile: LaunchProfile | null;
}) {
  const t = useT();
  const current = useProjectArguments(workspace.path, startup.path);
  const key = argumentsKey(workspace.path, startup.path);
  // A chosen set that no longer exists shows (and acts) as the profile's arguments.
  const value: ArgumentChoice = current.sets.some((s) => setChoice(s.id) === current.choice)
    ? current.choice
    : current.choice === 'none'
      ? 'none'
      : 'profile';
  const edit = () =>
    useArgumentSets.getState().edit({
      tabId,
      workspace: workspace.path,
      root: workspace.root,
      project: startup.path,
      name: startup.name,
      profile: profile?.name ?? null,
      ...(value.startsWith('set:') ? { select: value.slice(4) } : {}),
    });
  const label = t('debug.args.label');
  return (
    <Select<string>
      className="debug-args"
      aria-label={label}
      title={label}
      value={value}
      options={[
        {
          value: 'profile',
          label: t('debug.args.profile'),
          hint: profile?.commandLineArgs?.trim() || t('debug.args.noneHint'),
        },
        { value: 'none', label: t('debug.args.none') },
        ...(current.sets.length
          ? [
              `#${t('debug.args.sets')}` as const,
              ...current.sets.map((s) => ({
                value: setChoice(s.id) as string,
                label: s.name,
                hint: s.args.trim() || t('debug.args.noneHint'),
              })),
            ]
          : []),
        '-',
        { value: EDIT, label: t('debug.args.edit') },
      ]}
      onChange={(next) =>
        next === EDIT ? edit() : useArgumentSets.getState().choose(key, next as ArgumentChoice)
      }
    />
  );
}
