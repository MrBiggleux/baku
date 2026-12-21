// Argument sets of the startup project (lib/debug/argumentSets.ts): a list on the left (add,
// duplicate, move, remove), the selected set's name and command line on the right, with the
// arguments as the program will receive them (quotes resolved). Saved with Baku's state; "use"
// makes the selected set the one F5 and Ctrl+F5 pass, "run all" runs every set in turn.
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  ListVideo,
  Plus,
  SquareTerminal,
  Trash2,
} from 'lucide-react';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { useT, type Translate } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  argumentsKey,
  moved,
  newSetId,
  setChoice,
  setProblems,
  uniqueSetName,
  type ArgumentSet,
  type ArgumentSetProblem,
} from '../../lib/debug/argumentSets';
import { argsText } from '../../lib/debug/configurations';
import { profileOf } from '../../lib/debug/launch';
import { joinPath, parseArgs } from '../../lib/tasks';
import type { LaunchProfile } from '../../lib/types';
import {
  projectArguments,
  useArgumentSets,
  type ArgumentsEditRequest,
} from '../../store/argumentSets';
import { useRun } from '../../store/run';
import { notify } from '../../store/toasts';
import { Modal } from '../Modal';
import { Field } from '../ui';
import '../../styles/debug.css';

function problemText(problem: ArgumentSetProblem, sets: readonly ArgumentSet[], t: Translate) {
  if (problem.kind === 'noName') return t('debug.args.problems.noName');
  const name = sets.find((s) => s.id === problem.id)?.name.trim() ?? '';
  return t('debug.args.problems.duplicate', { name });
}

/** The launch profile chosen for the project, to show what its own arguments are. */
function useProfile(request: ArgumentsEditRequest): LaunchProfile | null | undefined {
  const [profile, setProfile] = useState<LaunchProfile | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void backend
      .launchProfiles(joinPath(request.root, request.project))
      .catch(() => [])
      .then((list) => alive && setProfile(profileOf(list, request.profile)));
    return () => {
      alive = false;
    };
  }, [request.root, request.project, request.profile]);
  return profile;
}

/** The arguments as the program receives them, one chip each (React tip: `key` by position). */
function ArgsPreview({ text }: { text: string }) {
  const t = useT();
  const args = parseArgs(text);
  return (
    <div className="args-preview" aria-live="polite">
      <span className="field-label">{t('debug.args.preview')}</span>
      {args.length ? (
        <ol className="args-chips">
          <AnimatePresence initial={false}>
            {args.map((arg, i) => (
              <motion.li
                key={`${i}`}
                className="args-chip mono"
                layout
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ duration: 0.12 }}
              >
                <span className="args-chip-index" aria-hidden>
                  {i}
                </span>
                {arg === '' ? <span className="faint">""</span> : arg}
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
      ) : (
        <p className="faint args-preview-empty">{t('debug.args.previewEmpty')}</p>
      )}
    </div>
  );
}

function Editor({ request }: { request: ArgumentsEditRequest }) {
  const t = useT();
  const key = argumentsKey(request.workspace, request.project);
  const initial = projectArguments(request.workspace, request.project);
  const [sets, setSets] = useState<ArgumentSet[]>(() => initial.sets.map((s) => ({ ...s })));
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const chosen = initial.choice.startsWith('set:') ? initial.choice.slice(4) : null;
    return (
      initial.sets.find((s) => s.id === request.select)?.id ??
      initial.sets.find((s) => s.id === chosen)?.id ??
      initial.sets[0]?.id ??
      null
    );
  });
  const profile = useProfile(request);
  const selectedIndex = sets.findIndex((s) => s.id === selectedId);
  const selected = sets[selectedIndex];
  const problems = setProblems(sets);
  const names = sets.map((s) => s.name);

  const close = () => useArgumentSets.getState().edit(null);
  const update = (patch: Partial<ArgumentSet>) =>
    setSets((list) => list.map((s) => (s.id === selectedId ? { ...s, ...patch } : s)));
  const add = () => {
    const set = { id: newSetId(), name: uniqueSetName(t('debug.args.newSet'), names), args: '' };
    setSets((list) => [...list, set]);
    setSelectedId(set.id);
  };
  const duplicate = () => {
    if (!selected) return;
    const set = { ...selected, id: newSetId(), name: uniqueSetName(selected.name.trim(), names) };
    setSets((list) => [...list.slice(0, selectedIndex + 1), set, ...list.slice(selectedIndex + 1)]);
    setSelectedId(set.id);
  };
  const remove = () => {
    if (!selected) return;
    const rest = sets.filter((s) => s.id !== selected.id);
    setSets(rest);
    setSelectedId(rest[Math.min(selectedIndex, rest.length - 1)]?.id ?? null);
  };
  const move = (step: -1 | 1) => setSets((list) => moved(list, selectedIndex, step));

  /** Saves; `use`: the selected set becomes the one F5 and Ctrl+F5 pass. */
  const save = (then?: 'use' | 'runAll') => {
    if (problems.length) return;
    const store = useArgumentSets.getState();
    store.save(key, sets, then === 'use' && selected ? setChoice(selected.id) : undefined);
    notify.flash(t('debug.args.saved'));
    close();
    if (then === 'runAll') void useRun.getState().runSets(request.tabId);
  };

  // The list is a listbox: ↑/↓ choose, Alt+↑/↓ move the set.
  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = ({ ArrowDown: 1, ArrowUp: -1 } as const)[e.key as 'ArrowDown' | 'ArrowUp'];
    if (!step || selectedIndex < 0) return;
    e.preventDefault();
    if (e.altKey) {
      move(step);
      return;
    }
    const next = sets[(selectedIndex + step + sets.length) % sets.length];
    setSelectedId(next.id);
    e.currentTarget.querySelector<HTMLElement>(`[data-set="${next.id}"]`)?.focus();
  };

  const profileNote =
    profile === undefined
      ? ''
      : !profile
        ? t('debug.args.noProfile')
        : profile.commandLineArgs?.trim()
          ? t('debug.args.profileArgs', { profile: profile.name, args: profile.commandLineArgs })
          : t('debug.args.profileNone', { profile: profile.name });

  return (
    <Modal
      open
      onClose={close}
      title={t('debug.args.title', { name: request.name })}
      icon={<SquareTerminal size={16} />}
      width={760}
      resizable="argument-sets"
      footer={
        <>
          <span className="launch-footer-note faint">
            {problems.length > 0 && (
              <span className="launch-warning" role="alert">
                {problemText(problems[0], sets, t)}
              </span>
            )}
          </span>
          <span className="grow" />
          <button type="button" className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={problems.length > 0 || !sets.length}
            onClick={() => save('runAll')}
          >
            <ListVideo size={14} aria-hidden /> {t('debug.args.saveRunAll')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={problems.length > 0 || !selected}
            onClick={() => save('use')}
          >
            <Check size={14} aria-hidden /> {t('debug.args.use')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={problems.length > 0}
            onClick={() => save()}
          >
            {t('common.save')}
          </button>
        </>
      }
    >
      <p className="faint args-intro">{t('debug.args.intro')}</p>
      <div className="launch-editor args-editor">
        <div className="launch-list">
          <div className="launch-list-head">
            <span className="field-label">{t('debug.args.sets')}</span>
            <span className="grow" />
            <button
              type="button"
              className="icon-btn"
              aria-label={t('debug.args.add')}
              data-tip={t('debug.args.add')}
              onClick={add}
            >
              <Plus size={14} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('debug.args.duplicate')}
              data-tip={t('debug.args.duplicate')}
              disabled={!selected}
              onClick={duplicate}
            >
              <Copy size={14} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('debug.args.moveUp')}
              data-tip={t('debug.args.moveUp')}
              disabled={selectedIndex <= 0}
              onClick={() => move(-1)}
            >
              <ArrowUp size={14} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={t('debug.args.moveDown')}
              data-tip={t('debug.args.moveDown')}
              disabled={selectedIndex < 0 || selectedIndex >= sets.length - 1}
              onClick={() => move(1)}
            >
              <ArrowDown size={14} />
            </button>
          </div>
          <div
            role="listbox"
            aria-label={t('debug.args.sets')}
            className="launch-items"
            onKeyDown={onListKey}
          >
            {sets.map((set) => {
              const on = set.id === selectedId;
              return (
                <button
                  key={set.id}
                  type="button"
                  role="option"
                  data-set={set.id}
                  aria-selected={on}
                  tabIndex={on || (!selected && set === sets[0]) ? 0 : -1}
                  className={`launch-item args-item${on ? ' selected' : ''}`}
                  onClick={() => setSelectedId(set.id)}
                >
                  <span className="launch-item-name">{set.name.trim() || '—'}</span>
                  <span className="args-item-line mono faint">
                    {set.args.trim() || t('debug.args.noneHint')}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="faint args-profile">
            {profileNote && <span>{profileNote}</span>}
            <span>{t('debug.args.stored')}</span>
          </p>
        </div>
        <div className="launch-detail">
          {selected ? (
            <div className="launch-form" key={selected.id}>
              <Field label={t('debug.args.name')}>
                <input
                  className="input"
                  value={selected.name}
                  data-autofocus
                  onChange={(e) => update({ name: e.target.value })}
                />
              </Field>
              <Field label={t('debug.args.commandLine')} help={t('debug.args.commandLineHint')}>
                <textarea
                  className="input mono args-line"
                  rows={3}
                  spellCheck={false}
                  value={selected.args}
                  placeholder={argsText(['--input', 'two words.csv', '--verbose'])}
                  onChange={(e) => update({ args: e.target.value.replace(/\r?\n/g, ' ') })}
                />
              </Field>
              <ArgsPreview text={selected.args} />
            </div>
          ) : (
            <div className="empty">
              <div className="empty-title">{t('debug.args.empty')}</div>
              <p className="faint">{t('debug.args.emptyHint')}</p>
              <button type="button" className="btn primary" data-autofocus onClick={add}>
                <Plus size={14} aria-hidden /> {t('debug.args.add')}
              </button>
            </div>
          )}
          {selected && (
            <div className="launch-detail-foot">
              <button type="button" className="btn danger" onClick={remove}>
                <Trash2 size={13} aria-hidden /> {t('debug.args.remove')}
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

export default function ArgumentSetsDialog() {
  const request = useArgumentSets((s) => s.editing);
  // React tip: `key` gives each opening a fresh draft, taken from the saved sets.
  return request ? (
    <Editor
      key={`${request.workspace}\n${request.project}\n${request.select ?? ''}`}
      request={request}
    />
  ) : null;
}
