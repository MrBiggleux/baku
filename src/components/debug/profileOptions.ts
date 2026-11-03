// Choices of a launch profile (issue #67), shared by the debug toolbar and the launch
// configuration editor: every profile of `launchSettings.json`, those Baku cannot launch (IIS
// Express, Docker…) shown disabled with the reason, the others with their first URL.
import type { Translate } from '../../i18n';
import { onWindows, profileBlocker } from '../../lib/debug/launch';
import type { LaunchProfile } from '../../lib/types';
import type { SelectOption } from '../Select';

export function profileOptions(profiles: readonly LaunchProfile[], t: Translate) {
  const windows = onWindows();
  return profiles.map((p): SelectOption<string> => {
    const blocker = profileBlocker(p, windows);
    return {
      value: p.name,
      label: p.name,
      hint: blocker ? t(`debug.blockers.${blocker}`) : p.applicationUrl?.split(';')[0],
      disabled: !!blocker,
    };
  });
}
