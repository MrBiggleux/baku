// `.settings` editor (issue #62, `Properties/Settings.settings` of .NET Framework projects): name,
// type, scope (Application / User) and value of each setting, the value edited according to its
// type (a switch for a boolean, one item per line for a `StringCollection`, a checked field for
// numbers). A save writes the file, then `App.config` / `Web.config` and `Settings.Designer.cs`
// are updated by the workspace host (store/settingsFile.ts). A settings file holds tens of
// settings: a plain table, no virtualisation.
import { Plus, Redo2, Trash2, Undo2 } from 'lucide-react';
import { memo, useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import { describeError, useT } from '../../i18n';
import { isMac } from '../../lib/shortcuts';
import {
  collectionItems,
  collectionValue,
  CONNECTION_STRING,
  SETTING_TYPES,
  STRING_COLLECTION,
  validSettingValue,
  type SettingScope,
} from '../../lib/resx/settings';
import { askConfirm } from '../../lib/confirm';
import { newSettingRow, useSettingsFile, type SettingRow } from '../../store/settingsFile';
import { notify } from '../../store/toasts';
import { Combobox, Select } from '../Select';
import '../../styles/resx.css';

/** Short labels of the usual types (`System.Int32` → `int`). */
const SHORT: Record<string, string> = {
  'System.String': 'string',
  'System.Boolean': 'bool',
  'System.Int32': 'int',
  'System.Int64': 'long',
  'System.Double': 'double',
  'System.Decimal': 'decimal',
  'System.DateTime': 'DateTime',
  'System.TimeSpan': 'TimeSpan',
  'System.Guid': 'Guid',
  [STRING_COLLECTION]: 'StringCollection',
};

export default function SettingsEditor({
  tabId,
  root,
  path,
}: {
  tabId: string;
  root: string;
  path: string;
}) {
  const t = useT();
  const session = useSettingsFile((s) => s.sessions[`${tabId}\n${path}`]);
  useEffect(() => {
    void useSettingsFile.getState().open(tabId, root, path);
  }, [tabId, root, path]);
  const [selected, setSelected] = useState<number | null>(null);

  const update = useCallback(
    (id: number, patch: Partial<SettingRow>) =>
      useSettingsFile
        .getState()
        .edit(tabId, path, (rows) =>
          rows.map((r) =>
            r.id === id && Object.entries(patch).some(([k, v]) => r[k as keyof SettingRow] !== v)
              ? { ...r, ...patch }
              : r,
          ),
        ),
    [tabId, path],
  );
  const rename = useCallback(
    (id: number, name: string) => {
      const rows = useSettingsFile.getState().get(tabId, path)?.rows ?? [];
      const clean = name.trim();
      if (!/^[A-Za-z_][\w]*$/.test(clean)) {
        notify.error(t('resx.settings.invalidName', { name: clean }));
        return false;
      }
      if (rows.some((r) => r.id !== id && r.name.toLowerCase() === clean.toLowerCase())) {
        notify.error(t('resx.nameTaken', { name: clean }));
        return false;
      }
      update(id, { name: clean });
      return true;
    },
    [tabId, path, t, update],
  );

  if (!session || session.status === 'loading')
    return <p className="resx-status faint">{t('resx.loading')}</p>;
  if (session.status === 'error')
    return (
      <div className="resx-status" role="alert">
        <p className="strong">{t('resx.openFailed')}</p>
        <p className="faint">{describeError(session.error, t)}</p>
      </div>
    );

  const add = () => {
    let name = 'Setting';
    for (let n = 2; session.rows.some((r) => r.name.toLowerCase() === name.toLowerCase()); n++)
      name = `Setting${n}`;
    const row = newSettingRow(name);
    useSettingsFile.getState().edit(tabId, path, (rows) => [...rows, row]);
    setSelected(row.id);
    requestAnimationFrame(() => document.getElementById(`settings-name-${row.id}`)?.focus());
  };
  const remove = async () => {
    const row = session.rows.find((r) => r.id === selected);
    if (!row) return;
    const ok = await askConfirm({
      title: t('resx.settings.deleteTitle'),
      message: t('resx.delete.single', { name: row.name }),
      confirmLabel: t('resx.delete.confirm'),
      danger: true,
    });
    if (ok)
      useSettingsFile.getState().edit(tabId, path, (rows) => rows.filter((r) => r.id !== row.id));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const mod = isMac ? e.metaKey : e.ctrlKey;
    if ((e.target as HTMLElement).closest('input, textarea, .combobox, .select')) return;
    if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey)
      useSettingsFile.getState().undo(tabId, path);
    else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)))
      useSettingsFile.getState().redo(tabId, path);
    else if (e.key === 'Insert') add();
    else return;
    e.preventDefault();
  };

  return (
    <div className="resx-editor settings-editor" onKeyDown={onKeyDown}>
      <div className="resx-toolbar">
        <span className="faint">
          {session.doc?.namespace
            ? `${session.doc.namespace}.${session.doc.className ?? 'Settings'}`
            : t('resx.settings.title')}
        </span>
        <span className="grow" />
        <button type="button" className="btn small" onClick={add}>
          <Plus size={13} aria-hidden />
          {t('resx.settings.add')}
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('resx.settings.deleteTitle')}
          data-tip={t('resx.settings.deleteTitle')}
          disabled={selected === null}
          onClick={() => void remove()}
        >
          <Trash2 size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('resx.undo')}
          data-tip={t('resx.undo')}
          disabled={!session.undo.length}
          onClick={() => useSettingsFile.getState().undo(tabId, path)}
        >
          <Undo2 size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('resx.redo')}
          data-tip={t('resx.redo')}
          disabled={!session.redo.length}
          onClick={() => useSettingsFile.getState().redo(tabId, path)}
        >
          <Redo2 size={14} />
        </button>
      </div>
      {session.diskChanged && (
        <p className="editor-banner" role="status">
          {t('resx.diskChanged')}{' '}
          <button
            type="button"
            className="btn small"
            onClick={() => void useSettingsFile.getState().open(tabId, root, path, true)}
          >
            {t('resx.reload')}
          </button>
        </p>
      )}
      <div className="settings-scroll">
        <table className="settings-table">
          <thead>
            <tr>
              <th scope="col">{t('resx.name')}</th>
              <th scope="col">{t('resx.settings.type')}</th>
              <th scope="col">{t('resx.settings.scope')}</th>
              <th scope="col">{t('resx.settings.value')}</th>
            </tr>
          </thead>
          <tbody>
            {session.rows.map((row) => (
              <SettingLine
                key={row.id}
                row={row}
                selected={row.id === selected}
                onSelect={setSelected}
                onUpdate={update}
                onRename={rename}
              />
            ))}
          </tbody>
        </table>
        {!session.rows.length && <p className="resx-empty faint">{t('resx.settings.empty')}</p>}
      </div>
      <p className="resx-footer faint">{t('resx.settings.footer')}</p>
    </div>
  );
}

interface LineProps {
  row: SettingRow;
  selected: boolean;
  onSelect: (id: number) => void;
  onUpdate: (id: number, patch: Partial<SettingRow>) => void;
  onRename: (id: number, name: string) => boolean;
}

/** A text field that commits on Enter or when left, Escape restores the value. */
function CommitField({
  id,
  value,
  label,
  invalid,
  multiline,
  onCommit,
}: {
  id?: string;
  value: string;
  label: string;
  invalid?: (value: string) => boolean;
  multiline?: boolean;
  onCommit: (value: string) => boolean | void;
}) {
  const [draft, setDraft] = useState(value);
  // React tip: the draft follows the stored value when it changes outside (undo, reload).
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  const bad = invalid?.(draft) ?? false;
  const commit = () => {
    if (draft === value) return;
    if (bad || onCommit(draft) === false) setDraft(value);
  };
  const common = {
    id,
    className: `input${multiline ? ' textarea' : ''}`,
    value: draft,
    'aria-label': label,
    'aria-invalid': bad,
    spellCheck: false,
    onBlur: commit,
  };
  return multiline ? (
    <textarea
      {...common}
      rows={Math.min(6, Math.max(2, draft.split('\n').length))}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setDraft(value);
      }}
    />
  ) : (
    <input
      {...common}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        else if (e.key === 'Escape') setDraft(value);
      }}
    />
  );
}

// React tip: `memo`, the row object keeps its identity until it changes.
const SettingLine = memo(function SettingLine({
  row,
  selected,
  onSelect,
  onUpdate,
  onRename,
}: LineProps) {
  const t = useT();
  const [type, setType] = useState(row.type);
  const [seenType, setSeenType] = useState(row.type);
  if (seenType !== row.type) {
    setSeenType(row.type);
    setType(row.type);
  }
  const typeLabels = SETTING_TYPES.map((name) => SHORT[name] ?? name);
  const commitType = (value: string) => {
    const full = SETTING_TYPES.find((n) => (SHORT[n] ?? n) === value) ?? value.trim();
    if (!full) {
      setType(row.type);
      return;
    }
    // A connection string is application-scoped, as Visual Studio requires.
    onUpdate(
      row.id,
      full === CONNECTION_STRING ? { type: full, scope: 'Application' } : { type: full },
    );
  };
  const label = (what: string) => `${row.name} — ${what}`;
  return (
    <tr
      className={selected ? 'selected' : undefined}
      onFocus={() => onSelect(row.id)}
      onClick={() => onSelect(row.id)}
    >
      <td>
        <CommitField
          id={`settings-name-${row.id}`}
          value={row.name}
          label={label(t('resx.name'))}
          invalid={(v) => !/^[A-Za-z_]\w*$/.test(v.trim())}
          onCommit={(v) => onRename(row.id, v)}
        />
      </td>
      <td>
        <Combobox
          value={SHORT[type] ?? type}
          onChange={setType}
          onPick={commitType}
          onBlur={(e) => commitType(e.target.value)}
          suggestions={typeLabels}
          aria-label={label(t('resx.settings.type'))}
        />
      </td>
      <td>
        <Select<SettingScope>
          value={row.scope}
          disabled={row.type === CONNECTION_STRING}
          onChange={(scope) => onUpdate(row.id, { scope })}
          aria-label={label(t('resx.settings.scope'))}
          options={[
            { value: 'Application', label: t('resx.settings.application') },
            { value: 'User', label: t('resx.settings.user') },
          ]}
        />
      </td>
      <td>
        {row.type === 'System.Boolean' ? (
          <Select<'True' | 'False'>
            value={/^true$/i.test(row.value) ? 'True' : 'False'}
            onChange={(value) => onUpdate(row.id, { value })}
            aria-label={label(t('resx.settings.value'))}
            options={[
              { value: 'True', label: 'True' },
              { value: 'False', label: 'False' },
            ]}
          />
        ) : row.type === STRING_COLLECTION ? (
          <CommitField
            multiline
            value={collectionItems(row.value).join('\n')}
            label={label(t('resx.settings.collection'))}
            onCommit={(v) =>
              onUpdate(row.id, {
                value: collectionValue(v.split('\n').filter((line) => line.trim() !== '')),
              })
            }
          />
        ) : (
          <CommitField
            value={row.value}
            label={label(t('resx.settings.value'))}
            invalid={(v) => !validSettingValue(row.type, v)}
            onCommit={(value) => onUpdate(row.id, { value })}
          />
        )}
      </td>
    </tr>
  );
});
