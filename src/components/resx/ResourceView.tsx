// View of a .NET resource file in the editor area (issue #62), loaded with `React.lazy` by
// EditorArea: the `.resx` table, the `.settings` table or the effective configuration of
// `appsettings.json`.
import type { ResourceKind } from '../../store/resourceView';
import AppSettingsView, { type DocumentText } from './AppSettingsView';
import ResxEditor from './ResxEditor';
import SettingsEditor from './SettingsEditor';

export default function ResourceView({
  kind,
  tabId,
  root,
  path,
  documentText,
}: {
  kind: ResourceKind;
  tabId: string;
  root: string;
  path: string;
  /** From the editor facade, passed down so that this chunk does not import it (ADR 0001). */
  documentText: DocumentText;
}) {
  // React tip: `key` gives each document its own component state (filters, selection).
  if (kind === 'resx') return <ResxEditor key={path} tabId={tabId} root={root} path={path} />;
  if (kind === 'settings')
    return <SettingsEditor key={path} tabId={tabId} root={root} path={path} />;
  return (
    <AppSettingsView key={path} tabId={tabId} root={root} path={path} documentText={documentText} />
  );
}
