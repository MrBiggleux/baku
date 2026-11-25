// Settings › Keymap (issue #28, new): the preset (Baku, Rider, Visual Studio) and a searchable
// table of every shortcut, where the user records their own keys over the preset.
import { AlertTriangle, Pencil, RotateCcw, Search, X } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import { fold } from '../../lib/listbox';
import {
  bindingsOf,
  comboFor,
  findConflicts,
  KEYMAP_IDS,
  KEYMAP_NAMES,
  presetShortcut,
  sameShortcut,
  SHORTCUT_SCOPES,
  strokeFromEvent,
  type KeymapId,
} from '../../lib/keymaps';
import {
  formatCombo,
  isMac,
  SHORTCUTS,
  type Combo,
  type Shortcut,
  type ShortcutId,
  type Stroke,
} from '../../lib/shortcuts';
import { useSettings } from '../../store/settings';
import { ComboKeys, Segmented, Setting } from '../ui';
import { ImportSettingsSetting } from './ImportSettingsSetting';

const IDS = Object.keys(SHORTCUTS) as ShortcutId[];

/** Saves the user's keys for a shortcut; keys equal to the preset's drop the user binding. */
function bind(id: ShortcutId, shortcut: Shortcut | null) {
  const { keymap, keyOverrides, set } = useSettings.getState();
  const next = { ...keyOverrides };
  if (sameShortcut(shortcut, presetShortcut(keymap, id))) delete next[id];
  else next[id] = shortcut;
  set({ keyOverrides: next });
}

export function KeymapSettings() {
  const t = useT();
  const keymap = useSettings((s) => s.keymap);
  const user = useSettings((s) => s.keyOverrides);
  const [query, setQuery] = useState('');
  const [recording, setRecording] = useState<ShortcutId | null>(null);
  // React tip: derived data in `useMemo`, computed again only when the bindings change.
  const bindings = useMemo(() => bindingsOf(keymap, user), [keymap, user]);
  const conflicts = useMemo(() => findConflicts(bindings, isMac), [bindings]);
  const rows = useMemo(() => {
    const q = fold(query.trim());
    return IDS.map((id) => {
      const combo = comboFor(id, bindings, isMac);
      return {
        id,
        name: t(`help.shortcutNames.${id}`),
        combo,
        keys: combo ? formatCombo(combo, t) : '',
        scope: t(`settings.keymap.scopes.${SHORTCUT_SCOPES[id]}`),
      };
    }).filter((r) => !q || fold(`${r.name} ${r.keys} ${r.scope}`).includes(q));
  }, [bindings, query, t]);
  const customised = Object.keys(user).length;

  return (
    <div className="settings-section">
      <Setting title={t('settings.keymap.preset')} desc={t('settings.keymap.presetDesc')}>
        <Segmented<KeymapId>
          aria-label={t('settings.keymap.preset')}
          value={keymap}
          onChange={(value) => useSettings.getState().set({ keymap: value, keymapChosen: true })}
          options={KEYMAP_IDS.map((id) => ({ value: id, label: KEYMAP_NAMES[id] }))}
        />
      </Setting>
      <ImportSettingsSetting />
      <div className="keymap-toolbar">
        <label className="keymap-search">
          <Search size={14} aria-hidden />
          <input
            className="input"
            type="search"
            value={query}
            placeholder={t('settings.keymap.search')}
            aria-label={t('settings.keymap.search')}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {customised > 0 && (
          <button
            type="button"
            className="btn small"
            onClick={() => useSettings.getState().set({ keyOverrides: {} })}
          >
            <RotateCcw size={13} />
            {t('settings.keymap.resetAll', { count: customised })}
          </button>
        )}
      </div>
      <p className="faint keymap-hint">{t('settings.keymap.hint')}</p>
      <table className="keymap-table">
        <thead>
          <tr>
            <th>{t('help.shortcutsHead.action')}</th>
            <th>{t('help.shortcutsHead.keys')}</th>
            <th>
              <span className="sr-only">{t('settings.keymap.actions')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <KeymapRow
              key={row.id}
              id={row.id}
              name={row.name}
              combo={row.combo}
              custom={row.id in user}
              conflicts={conflicts[row.id]}
              recording={recording === row.id}
              setRecording={setRecording}
            />
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="faint">{t('settings.keymap.noMatch')}</p>}
    </div>
  );
}

interface RowProps {
  id: ShortcutId;
  name: string;
  combo: Combo | null;
  custom: boolean;
  conflicts: ShortcutId[] | undefined;
  recording: boolean;
  setRecording: (id: ShortcutId | null) => void;
}

// React tip: `memo` with stable props (`setRecording` is a state setter, `combo` keeps its
// identity until the bindings change): recording one row re-renders only that row and the
// one recorded before.
const KeymapRow = memo(function KeymapRow(props: RowProps) {
  const { id, name, combo, custom, conflicts, recording, setRecording } = props;
  const t = useT();
  return (
    <tr className={custom ? 'custom' : undefined}>
      <td>
        <div className="keymap-name">
          {name}
          <span className="keymap-scope">{t(`settings.keymap.scopes.${SHORTCUT_SCOPES[id]}`)}</span>
          {custom && <span className="keymap-custom">{t('settings.keymap.custom')}</span>}
        </div>
        {conflicts && (
          <div className="keymap-conflict" role="note">
            <AlertTriangle size={12} aria-hidden />
            {t('settings.keymap.conflict', {
              names: conflicts.map((other) => t(`help.shortcutNames.${other}`)).join(', '),
            })}
          </div>
        )}
      </td>
      <td className="keymap-keys">
        {recording ? (
          <KeyRecorder
            onDone={(recorded) => {
              setRecording(null);
              bind(id, recorded);
            }}
            onCancel={() => setRecording(null)}
          />
        ) : combo ? (
          <ComboKeys combo={combo} />
        ) : (
          <span className="faint">{t('settings.keymap.unbound')}</span>
        )}
      </td>
      <td className="keymap-actions">
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('settings.keymap.record', { name })}
          data-tip={t('settings.keymap.recordTip')}
          onClick={() => setRecording(id)}
        >
          <Pencil size={13} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('settings.keymap.remove', { name })}
          data-tip={t('settings.keymap.removeTip')}
          disabled={!combo}
          onClick={() => bind(id, null)}
        >
          <X size={13} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('settings.keymap.reset', { name })}
          data-tip={t('settings.keymap.resetTip')}
          disabled={!custom}
          onClick={() => {
            const { keyOverrides, set } = useSettings.getState();
            const next = { ...keyOverrides };
            delete next[id];
            set({ keyOverrides: next });
          }}
        >
          <RotateCcw size={13} />
        </button>
      </td>
    </tr>
  );
});

/**
 * Records a combination: one stroke, or two for a chord (the second within 1.5 s). Enter
 * confirms a single stroke at once, Escape cancels, Tab leaves the field (and cancels).
 */
function KeyRecorder({
  onDone,
  onCancel,
}: {
  onDone: (shortcut: Shortcut) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  // React tip: the latest callbacks in a ref, so the timer below does not restart when the
  // parent re-renders with new functions.
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    box.current?.focus();
  }, []);
  useEffect(() => {
    if (strokes.length === 0) return;
    const combo: Combo = strokes.length === 2 ? { ...strokes[0], chord: strokes[1] } : strokes[0];
    if (strokes.length === 2) {
      done.current(combo);
      return;
    }
    const timer = setTimeout(() => done.current(combo), 1500);
    return () => clearTimeout(timer);
  }, [strokes]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    if (e.key === 'Tab' && plain) return;
    // Consumed here: neither the shortcuts of the application nor the window see it.
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    if (e.key === 'Escape' && plain) return onCancel();
    if (e.key === 'Enter' && plain && strokes.length === 1) return onDone(strokes[0]);
    const stroke = strokeFromEvent(e, isMac);
    if (stroke) setStrokes((s) => [...s, stroke].slice(0, 2));
  };

  return (
    <div
      ref={box}
      className="key-recorder"
      role="textbox"
      tabIndex={0}
      aria-label={t('settings.keymap.recording')}
      // The Modal leaves Escape to this field (it cancels the recording, not the window).
      data-own-escape
      onKeyDown={onKeyDown}
      onBlur={onCancel}
    >
      {strokes.length ? (
        <ComboKeys combo={strokes[0]} />
      ) : (
        <span className="faint">{t('settings.keymap.pressKeys')}</span>
      )}
    </div>
  );
}
