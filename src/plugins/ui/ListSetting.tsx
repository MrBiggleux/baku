// A `list` setting of a plugin (API 1.1): items edited by the user, such as the Jira sites, the
// GitHub accounts or the webhooks of the built-in plugins. Each item is a group of the
// setting's `fields`, with an `id` given here; its secret fields go straight to the keychain
// (`<key>.<id>.<field>`), never to the settings nor to the plugin. Saved together with "Save",
// so that a half-typed site is never used; removing an item removes its secrets (the engine).
import { Plus, Save, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { SettingContribution } from '@baku/plugin-api';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { useSettings } from '../../store/settings';
import { Select } from '../../components/Select';
import { Switch } from '../../components/ui';
import { savePluginSecret, savePluginSetting } from '../actions';
import { manifestText, newItemId, type ListItem } from '../model';
import type { PluginInfo } from '../types';

/** A new item with the defaults of the fields. */
function blank(setting: SettingContribution): ListItem {
  const item: ListItem = { id: newItemId() };
  for (const field of setting.fields ?? [])
    if (field.type !== 'secret' && field.default !== undefined) item[field.key] = field.default;
  return item;
}

export function ListSetting({ info, setting }: { info: PluginInfo; setting: SettingContribution }) {
  const t = useT();
  const language = useSettings((s) => s.language);
  const text = (value: string | undefined) => manifestText(info, value, language);
  const stored = useMemo(
    () =>
      (Array.isArray(info.settings[setting.key]) ? info.settings[setting.key] : []) as ListItem[],
    [info.settings, setting.key],
  );
  const [items, setItems] = useState<ListItem[]>(stored);
  // React tip: the saved list changes (saved, migrated, reloaded): the draft follows it, adjusted
  // while rendering rather than in an effect.
  const [base, setBase] = useState(stored);
  if (base !== stored) {
    setBase(stored);
    setItems(stored);
  }
  // Secrets typed and not saved yet, by keychain name; and which ones exist.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [has, setHas] = useState<Record<string, boolean>>({});
  const fields = useMemo(() => setting.fields ?? [], [setting.fields]);
  const secretNames = useMemo(
    () =>
      stored.flatMap((item) =>
        fields.filter((f) => f.type === 'secret').map((f) => `${setting.key}.${item.id}.${f.key}`),
      ),
    [stored, fields, setting.key],
  );

  useEffect(() => {
    let live = true;
    void Promise.all(
      secretNames.map((name) =>
        backend.plugins
          .secretHas(info.manifest.id, name)
          .then((value) => [name, value] as const)
          .catch(() => [name, false] as const),
      ),
    ).then((entries) => live && setHas(Object.fromEntries(entries)));
    return () => {
      live = false;
    };
  }, [info.manifest.id, secretNames]);

  const dirty = JSON.stringify(items) !== JSON.stringify(stored) || Object.keys(typed).length > 0;
  const change = (index: number, key: string, value: unknown) =>
    setItems((list) => list.map((item, i) => (i === index ? { ...item, [key]: value } : item)));
  const save = async () => {
    const clean = items.map((item) =>
      Object.fromEntries(Object.entries(item).filter(([, v]) => v !== '' && v !== undefined)),
    );
    await savePluginSetting(info, setting.key, clean);
    for (const [name, value] of Object.entries(typed))
      if (clean.some((item) => name.startsWith(`${setting.key}.${item.id}.`)))
        await savePluginSecret(info, name, value);
    setHas((h) => ({ ...h, ...Object.fromEntries(Object.keys(typed).map((n) => [n, true])) }));
    setTyped({});
  };

  return (
    <div className="plugin-list-setting" role="group" aria-label={text(setting.title)}>
      <div className="plugin-list-head">
        <div>
          <div>{text(setting.title)}</div>
          {setting.description && <div className="desc">{text(setting.description)}</div>}
        </div>
      </div>
      {items.length === 0 && <p className="desc">{t('plugins.list.empty')}</p>}
      {items.map((item, index) => {
        const label =
          (typeof item.name === 'string' && item.name) ||
          (typeof item.baseUrl === 'string' && item.baseUrl) ||
          t('plugins.list.untitled');
        return (
          <fieldset key={item.id} className="plugin-list-item">
            <legend>{label}</legend>
            {fields.map((field) => {
              const title = text(field.title);
              const desc = field.description ? text(field.description) : undefined;
              const value = item[field.key];
              const id = `${info.manifest.id}-${setting.key}-${item.id}-${field.key}`;
              if (field.type === 'boolean')
                return (
                  <div key={field.key} className="setting">
                    <div>
                      <div>{title}</div>
                      {desc && <div className="desc">{desc}</div>}
                    </div>
                    <Switch
                      label={title}
                      on={value === true}
                      onChange={(on) => change(index, field.key, on)}
                    />
                  </div>
                );
              if (field.type === 'enum')
                return (
                  <label key={field.key} className="field">
                    <span>{title}</span>
                    <Select<string>
                      aria-label={title}
                      value={String(value ?? field.default ?? '')}
                      options={(field.options ?? []).map((o) => ({
                        value: o.value,
                        label: text(o.title),
                      }))}
                      onChange={(v) => change(index, field.key, v)}
                    />
                    {desc && <small className="desc">{desc}</small>}
                  </label>
                );
              if (field.type === 'secret') {
                const name = `${setting.key}.${item.id}.${field.key}`;
                return (
                  <label key={field.key} className="field" htmlFor={id}>
                    <span>{title}</span>
                    <input
                      id={id}
                      className="input"
                      type="password"
                      autoComplete="off"
                      value={typed[name] ?? ''}
                      placeholder={has[name] ? '••••••••' : undefined}
                      onChange={(e) => setTyped((s) => ({ ...s, [name]: e.target.value }))}
                    />
                    <small className="desc">
                      {desc ? `${desc} ` : ''}
                      {has[name] ? t('plugins.secretSet') : t('plugins.secretNotSet')}
                    </small>
                  </label>
                );
              }
              return (
                <label key={field.key} className="field" htmlFor={id}>
                  <span>{title}</span>
                  <input
                    id={id}
                    className="input"
                    type={
                      field.type === 'number' ? 'number' : field.type === 'url' ? 'url' : 'text'
                    }
                    placeholder={field.type === 'url' ? 'https://' : undefined}
                    value={value === undefined ? '' : String(value)}
                    onChange={(e) =>
                      change(
                        index,
                        field.key,
                        field.type === 'number' && e.target.value !== ''
                          ? Number(e.target.value)
                          : e.target.value,
                      )
                    }
                  />
                  {desc && <small className="desc">{desc}</small>}
                </label>
              );
            })}
            <div className="plugins-toolbar">
              <button
                type="button"
                className="btn small danger"
                onClick={() => setItems((list) => list.filter((_, i) => i !== index))}
              >
                <Trash2 size={13} aria-hidden /> {t('plugins.list.remove')}
              </button>
            </div>
          </fieldset>
        );
      })}
      <div className="plugins-toolbar">
        <button
          type="button"
          className="btn small"
          onClick={() => setItems((list) => [...list, blank(setting)])}
        >
          <Plus size={13} aria-hidden /> {t('plugins.list.add')}
        </button>
        <button
          type="button"
          className="btn small primary"
          disabled={!dirty}
          onClick={() => void save()}
        >
          <Save size={13} aria-hidden /> {t('plugins.list.save')}
        </button>
      </div>
    </div>
  );
}
