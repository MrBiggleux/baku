// Effective configuration of `appsettings.json` (issue #62): the base file merged with
// `appsettings.<Environment>.json` (the environment chosen in a list), one row per key with its
// value and the file it comes from; a value that replaces another shows what it replaces.
// Read-only: the files are edited in the text editor. Unsaved changes of an open file are used.
import { Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { describeError, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { onDisk } from '../../lib/locations';
import {
  configBase,
  environmentsOf,
  flattenConfig,
  mergeConfig,
  parseJsonc,
  type ConfigEntry,
} from '../../lib/resx/appsettings';
import { onFilesChanged } from '../../store/fsWatch';
import { Select } from '../Select';
import '../../styles/resx.css';

/** Current text of a loaded document, `undefined` when it is not loaded. */
export type DocumentText = (tabId: string, path: string) => string | undefined;

const NONE = '';

export default function AppSettingsView({
  tabId,
  root,
  path,
  documentText,
}: {
  tabId: string;
  root: string;
  path: string;
  /** Text of an open document (the editor facade, given by the editor area: ADR 0001). */
  documentText: DocumentText;
}) {
  const t = useT();
  const dir = path.split('/').slice(0, -1).join('/');
  const name = path.split('/').pop() ?? path;
  const base = configBase(name) ?? 'appsettings';
  const [siblings, setSiblings] = useState<string[]>([]);
  const [env, setEnv] = useState<string>(NONE);
  const [query, setQuery] = useState('');
  const [state, setState] = useState<{ entries: ConfigEntry[] } | { error: unknown } | null>(null);
  const [version, setVersion] = useState(0);

  // Files of the folder (environments), read again when the folder changes on disk.
  useEffect(() => {
    let current = true;
    void backend.listFiles(...onDisk(root, dir), [], true).then(
      (entries) => current && setSiblings(entries.filter((e) => !e.isDir).map((e) => e.name)),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [root, dir, version]);
  useEffect(() => {
    const prefix = dir ? `${dir}/` : '';
    return onFilesChanged((tab, _root, files) => {
      if (tab !== tabId) return;
      if (!files || files.some((f) => f.startsWith(prefix) && f.endsWith('.json')))
        setVersion((v) => v + 1);
    });
  }, [tabId, dir]);
  const environments = useMemo(() => environmentsOf(base, siblings), [base, siblings]);
  // Development first when it exists (ASP.NET Core's default for `dotnet run`).
  const chosen =
    env !== NONE && environments.includes(env)
      ? env
      : (environments.find((e) => /^development$/i.test(e)) ?? environments[0] ?? NONE);

  useEffect(() => {
    let current = true;
    const join = (file: string) => (dir ? `${dir}/${file}` : file);
    const envFile = chosen
      ? siblings.find((s) => s.toLowerCase() === `${base}.${chosen}.json`.toLowerCase())
      : undefined;
    const files = [name, ...(envFile ? [envFile] : [])];
    const read = async (file: string) =>
      documentText(tabId, join(file)) ?? (await backend.readFile(...onDisk(root, join(file)))).text;
    void Promise.all(files.map(async (file) => flattenConfig(parseJsonc(await read(file)), file)))
      .then((layers) => current && setState({ entries: mergeConfig(layers) }))
      .catch((error: unknown) => current && setState({ error }));
    return () => {
      current = false;
    };
  }, [tabId, root, dir, name, base, chosen, siblings, version, documentText]);

  const entries = useMemo(() => (state && 'entries' in state ? state.entries : []), [state]);
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle
      ? entries.filter(
          (e) =>
            e.key.toLowerCase().includes(needle) || e.value.value.toLowerCase().includes(needle),
        )
      : entries;
  }, [entries, query]);

  return (
    <div className="resx-editor appsettings-view">
      <div className="resx-toolbar">
        <span className="faint">{t('resx.appsettings.environment')}</span>
        <Select<string>
          value={chosen}
          onChange={setEnv}
          aria-label={t('resx.appsettings.environment')}
          options={
            environments.length
              ? environments.map((e) => ({ value: e, label: e }))
              : [{ value: NONE, label: t('resx.appsettings.baseOnly') }]
          }
        />
        <span className="resx-search">
          <Search size={13} aria-hidden />
          <input
            className="input"
            type="search"
            value={query}
            placeholder={t('resx.appsettings.search')}
            aria-label={t('resx.appsettings.search')}
            onChange={(e) => setQuery(e.target.value)}
          />
        </span>
        <span className="grow" />
        <span className="faint">{t('resx.appsettings.readOnly')}</span>
      </div>
      {state && 'error' in state ? (
        <div className="resx-status" role="alert">
          <p className="strong">{t('resx.appsettings.invalid')}</p>
          <p className="faint">{describeError(state.error, t)}</p>
        </div>
      ) : (
        <div className="settings-scroll">
          <table className="settings-table appsettings-table">
            <caption className="sr-only">
              {t('resx.appsettings.caption', {
                environment: chosen || t('resx.appsettings.baseOnly'),
              })}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t('resx.appsettings.key')}</th>
                <th scope="col">{t('resx.settings.value')}</th>
                <th scope="col">{t('resx.appsettings.source')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((entry) => (
                <tr key={entry.key}>
                  <th scope="row" className="appsettings-key">
                    {entry.key.split(':').map((part, i, all) => (
                      <span key={i} className={i < all.length - 1 ? 'faint' : undefined}>
                        {part}
                        {i < all.length - 1 && ':'}
                      </span>
                    ))}
                  </th>
                  <td>
                    <span className={`appsettings-value kind-${entry.value.kind}`}>
                      {entry.value.value}
                    </span>
                    {entry.overridden.map((old, i) => (
                      <span
                        key={i}
                        className="appsettings-overridden"
                        data-tip={t('resx.appsettings.replaces', { file: old.source })}
                      >
                        <s>{old.value}</s>
                      </span>
                    ))}
                  </td>
                  <td>
                    <span
                      className={`appsettings-source${entry.value.source === name ? '' : ' env'}`}
                    >
                      {entry.value.source}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && state && <p className="resx-empty faint">{t('resx.noMatch')}</p>}
        </div>
      )}
      <p className="resx-footer faint">{t('resx.appsettings.footer', { count: entries.length })}</p>
    </div>
  );
}
