// Segmented control of a .NET resource file in the tab bar (issue #62): its view (resources,
// settings, effective configuration) or its text (XML, JSON). Keyboard: ←/→.
import { Braces, Code2, Languages, ListTree, Settings2 } from 'lucide-react';
import { useMemo } from 'react';
import { useT } from '../../i18n';
import type { ResourceKind, ResourceMode } from '../../store/resourceView';
import { Segmented } from '../ui';

const VIEW_ICONS = { resx: Languages, settings: Settings2, appsettings: ListTree };

export function ResourceModes({
  kind,
  value,
  onChange,
}: {
  kind: ResourceKind;
  value: ResourceMode;
  onChange: (mode: ResourceMode) => void;
}) {
  const t = useT();
  const options = useMemo(() => {
    const View = VIEW_ICONS[kind];
    const Text = kind === 'appsettings' ? Braces : Code2;
    return [
      {
        value: 'view' as const,
        title: t(`resx.modes.${kind}Tip`),
        label: (
          <>
            <View size={13} aria-hidden />
            {t(`resx.modes.${kind}`)}
          </>
        ),
      },
      {
        value: 'text' as const,
        title: t(kind === 'appsettings' ? 'resx.modes.jsonTip' : 'resx.modes.xmlTip'),
        label: (
          <>
            <Text size={13} aria-hidden />
            {t(kind === 'appsettings' ? 'resx.modes.json' : 'resx.modes.xml')}
          </>
        ),
      },
    ];
  }, [kind, t]);
  return (
    <Segmented<ResourceMode>
      value={value}
      options={options}
      onChange={onChange}
      aria-label={t('resx.modes.label')}
    />
  );
}
