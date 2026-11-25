// Debug section of the properties window: the launch profiles of `Properties/launchSettings.json`
// (Run and Debug start the selected one), and the IIS Express settings of the same file for the
// Web section of ASP.NET Core projects. The draft is lib/launchSettings.ts; the window writes it.
import { AnimatePresence, motion } from 'motion/react';
import { Copy, FileCode2, Play, Plus, Rocket, Trash2, X } from 'lucide-react';
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Translate } from '../../i18n';
import {
  copyProfile,
  environmentRow,
  isLaunchable,
  LAUNCH_COMMANDS,
  newProfile,
  uniqueName,
  type IisDraft,
  type LaunchDraft,
  type LaunchProblem,
  type ProfileDraft,
} from '../../lib/launchSettings';
import { Select } from '../Select';
import { Empty, Switch } from '../ui';

/** A row of the form: label (and the key of the file), control, hint. */
function Row({
  label,
  name,
  hint,
  error,
  children,
  id,
}: {
  label: string;
  name?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  id: string;
}) {
  return (
    <div className="props-row lprof-row">
      <label className="props-label" htmlFor={id}>
        {label}
        {name && <span className="props-name mono faint">{name}</span>}
      </label>
      <div className="props-control">
        {children}
        {error && (
          <span className="new-file-error" role="alert">
            {error}
          </span>
        )}
        {hint && <span className="props-hint faint">{hint}</span>}
      </div>
    </div>
  );
}

export function LaunchProfilesEditor({
  draft,
  problems,
  invalid,
  onChange,
  onOpenFile,
  t,
}: {
  draft: LaunchDraft;
  problems: readonly LaunchProblem[];
  /** The file could not be read (not JSON): shown, not edited. */
  invalid: string | null;
  onChange: (draft: LaunchDraft) => void;
  onOpenFile: (() => void) | null;
  t: Translate;
}) {
  const [selectedId, setSelectedId] = useState<number | null>(draft.profiles[0]?.id ?? null);
  const selected =
    draft.profiles.find((p) => p.id === selectedId) ?? draft.profiles[0] ?? undefined;

  const setProfiles = (profiles: ProfileDraft[]) => onChange({ ...draft, profiles });
  const update = (id: number, patch: Partial<ProfileDraft>) =>
    setProfiles(draft.profiles.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const names = draft.profiles.map((p) => p.name);
  const add = (command: 'Project' | 'Executable') => {
    const profile = newProfile(
      uniqueName(t(`dotnet.properties.launch.new${command}`), names),
      command,
    );
    setProfiles([...draft.profiles, profile]);
    setSelectedId(profile.id);
  };
  const copy = () => {
    if (!selected) return;
    const profile = copyProfile(selected, uniqueName(selected.name.trim() || 'Profile', names));
    const at = draft.profiles.indexOf(selected) + 1;
    setProfiles([...draft.profiles.slice(0, at), profile, ...draft.profiles.slice(at)]);
    setSelectedId(profile.id);
  };
  const remove = () => {
    if (!selected) return;
    const at = draft.profiles.indexOf(selected);
    const rest = draft.profiles.filter((p) => p.id !== selected.id);
    setProfiles(rest);
    setSelectedId(rest[Math.min(at, rest.length - 1)]?.id ?? null);
  };

  // Profiles listed as a listbox: ↑/↓ choose, the form follows.
  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || !selected) return;
    e.preventDefault();
    const list = draft.profiles;
    const next = list[(list.indexOf(selected) + step + list.length) % list.length];
    setSelectedId(next.id);
    e.currentTarget.querySelector<HTMLElement>(`[data-profile="${next.id}"]`)?.focus();
  };

  const file = (
    <p className="props-note faint lprof-note">
      {t('dotnet.properties.launch.note')}
      {onOpenFile && (
        <button type="button" className="btn ghost small" onClick={onOpenFile}>
          <FileCode2 size={13} aria-hidden />
          {t('dotnet.properties.launch.openFile')}
        </button>
      )}
    </p>
  );

  if (invalid)
    return (
      <>
        {file}
        <p role="alert" className="new-file-error">
          {t('dotnet.properties.launch.invalid')} — {invalid}
        </p>
      </>
    );

  const actions = (
    <div className="lprof-actions">
      <button type="button" className="btn small" onClick={() => add('Project')}>
        <Plus size={13} aria-hidden />
        {t('dotnet.properties.launch.addProject')}
      </button>
      <button type="button" className="btn small" onClick={() => add('Executable')}>
        <Plus size={13} aria-hidden />
        {t('dotnet.properties.launch.addExecutable')}
      </button>
    </div>
  );

  if (!selected)
    return (
      <>
        {file}
        <Empty icon={<Rocket size={26} />} title={t('dotnet.properties.launch.empty')}>
          <p className="faint">{t('dotnet.properties.launch.emptyHint')}</p>
          {actions}
        </Empty>
      </>
    );

  return (
    <>
      {file}
      <div className="lprof">
        <div className="lprof-side">
          <div
            className="lprof-list"
            role="listbox"
            aria-label={t('dotnet.properties.launch.profiles')}
            onKeyDown={onListKey}
          >
            <AnimatePresence initial={false}>
              {draft.profiles.map((profile) => {
                const wrong = problems.some(
                  (p) => p.kind !== 'ssl-port' && p.profile === profile.id,
                );
                return (
                  <motion.button
                    key={profile.id}
                    layout
                    type="button"
                    role="option"
                    data-profile={profile.id}
                    aria-selected={profile.id === selected.id}
                    tabIndex={profile.id === selected.id ? 0 : -1}
                    className={`lprof-item${profile.id === selected.id ? ' selected' : ''}${wrong ? ' wrong' : ''}`}
                    onClick={() => setSelectedId(profile.id)}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -8, transition: { duration: 0.12 } }}
                    transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                  >
                    {isLaunchable(profile.commandName) ? (
                      <Play size={12} aria-hidden className="lprof-icon" />
                    ) : (
                      <span className="lprof-icon" aria-hidden />
                    )}
                    <span className="lprof-name">
                      {profile.name.trim() || t('dotnet.properties.launch.unnamed')}
                    </span>
                    <span className="lprof-command faint">{profile.commandName}</span>
                  </motion.button>
                );
              })}
            </AnimatePresence>
          </div>
          {actions}
          <div className="lprof-actions">
            <button
              type="button"
              className="btn ghost small"
              data-tip={t('dotnet.properties.launch.copy')}
              aria-label={t('dotnet.properties.launch.copy')}
              onClick={copy}
            >
              <Copy size={13} aria-hidden />
            </button>
            <button
              type="button"
              className="btn ghost small danger"
              data-tip={t('dotnet.properties.launch.remove')}
              aria-label={t('dotnet.properties.launch.remove')}
              onClick={remove}
            >
              <Trash2 size={13} aria-hidden />
            </button>
          </div>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={selected.id}
            className="lprof-form"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.08 } }}
            transition={{ duration: 0.16 }}
          >
            <ProfileForm
              profile={selected}
              problems={problems.filter((p) => p.kind !== 'ssl-port' && p.profile === selected.id)}
              onChange={(patch) => update(selected.id, patch)}
              t={t}
            />
          </motion.div>
        </AnimatePresence>
      </div>
    </>
  );
}

function ProfileForm({
  profile,
  problems,
  onChange,
  t,
}: {
  profile: ProfileDraft;
  problems: readonly LaunchProblem[];
  onChange: (patch: Partial<ProfileDraft>) => void;
  t: Translate;
}) {
  const id = useId();
  const nameError = problems.find(
    (p) => p.kind === 'profile-empty' || p.kind === 'profile-duplicate',
  );
  const commands: string[] = [...LAUNCH_COMMANDS];
  if (profile.commandName && !commands.includes(profile.commandName))
    commands.push(profile.commandName);
  const text = (
    key: 'executablePath' | 'commandLineArgs' | 'workingDirectory' | 'applicationUrl' | 'launchUrl',
    extra?: { disabled?: boolean; placeholder?: string },
  ) => (
    <Row
      id={`${id}-${key}`}
      label={t(`dotnet.properties.launch.fields.${key}`)}
      name={key}
      hint={t(`dotnet.properties.launch.hints.${key}`)}
    >
      <input
        id={`${id}-${key}`}
        className="input mono"
        spellCheck={false}
        value={profile[key]}
        disabled={extra?.disabled}
        placeholder={extra?.placeholder}
        onChange={(e) => onChange({ [key]: e.target.value })}
      />
    </Row>
  );
  const project = profile.commandName === 'Project';

  return (
    <>
      <Row
        id={`${id}-name`}
        label={t('dotnet.properties.launch.fields.name')}
        error={nameError && t(`dotnet.properties.launch.problems.${nameError.kind}`)}
      >
        <input
          id={`${id}-name`}
          className="input"
          value={profile.name}
          aria-invalid={!!nameError}
          onChange={(e) => onChange({ name: e.target.value })}
        />
      </Row>
      <Row
        id={`${id}-command`}
        label={t('dotnet.properties.launch.fields.commandName')}
        name="commandName"
        hint={
          isLaunchable(profile.commandName)
            ? t('dotnet.properties.launch.hints.commandName')
            : t('dotnet.properties.launch.notLaunched')
        }
      >
        <Select
          id={`${id}-command`}
          value={profile.commandName}
          onChange={(commandName) => onChange({ commandName })}
          options={commands.map((c) => ({ value: c, label: c }))}
        />
      </Row>
      {profile.commandName === 'Executable' && text('executablePath')}
      {text('commandLineArgs')}
      {text('workingDirectory')}
      {(project || profile.applicationUrl) &&
        text('applicationUrl', { placeholder: 'https://localhost:5001;http://localhost:5000' })}
      <Row
        id={`${id}-browser`}
        label={t('dotnet.properties.launch.fields.launchBrowser')}
        name="launchBrowser"
      >
        <Switch
          id={`${id}-browser`}
          on={profile.launchBrowser}
          onChange={(launchBrowser) => onChange({ launchBrowser })}
        />
      </Row>
      {text('launchUrl', { disabled: !profile.launchBrowser, placeholder: 'swagger' })}
      <EnvironmentTable profile={profile} problems={problems} onChange={onChange} t={t} />
    </>
  );
}

function EnvironmentTable({
  profile,
  problems,
  onChange,
  t,
}: {
  profile: ProfileDraft;
  problems: readonly LaunchProblem[];
  onChange: (patch: Partial<ProfileDraft>) => void;
  t: Translate;
}) {
  const rows = profile.environment;
  const set = (rowId: number, patch: { name?: string; value?: string }) =>
    onChange({ environment: rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)) });
  return (
    <div className="lprof-env">
      <h4 className="props-group">{t('dotnet.properties.launch.fields.environment')}</h4>
      {rows.length > 0 && (
        <div
          className="lprof-env-grid"
          role="group"
          aria-label={t('dotnet.properties.launch.fields.environment')}
        >
          <span className="field-label">{t('dotnet.properties.launch.variable')}</span>
          <span className="field-label">{t('dotnet.properties.launch.value')}</span>
          <span />
          <AnimatePresence initial={false}>
            {rows.map((row) => {
              const duplicate = problems.some(
                (p) => p.kind === 'variable-duplicate' && p.row === row.id,
              );
              return (
                <motion.div
                  key={row.id}
                  className="lprof-env-row"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0, transition: { duration: 0.12 } }}
                >
                  <input
                    className="input mono"
                    spellCheck={false}
                    value={row.name}
                    aria-label={t('dotnet.properties.launch.variable')}
                    aria-invalid={duplicate}
                    data-tip={
                      duplicate
                        ? t('dotnet.properties.launch.problems.variable-duplicate')
                        : undefined
                    }
                    placeholder="ASPNETCORE_ENVIRONMENT"
                    onChange={(e) => set(row.id, { name: e.target.value })}
                  />
                  <input
                    className="input mono"
                    spellCheck={false}
                    value={row.value}
                    aria-label={t('dotnet.properties.launch.value')}
                    onChange={(e) => set(row.id, { value: e.target.value })}
                  />
                  <button
                    type="button"
                    className="btn ghost small"
                    aria-label={t('dotnet.properties.launch.removeVariable', { name: row.name })}
                    data-tip={t('dotnet.properties.launch.removeVariable', { name: row.name })}
                    onClick={() => onChange({ environment: rows.filter((r) => r.id !== row.id) })}
                  >
                    <X size={13} aria-hidden />
                  </button>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
      <button
        type="button"
        className="btn small"
        onClick={() => onChange({ environment: [...rows, environmentRow()] })}
      >
        <Plus size={13} aria-hidden />
        {t('dotnet.properties.launch.addVariable')}
      </button>
      <p className="props-hint faint">{t('dotnet.properties.launch.environmentHint')}</p>
    </div>
  );
}

/** Web section of an ASP.NET Core project: `iisSettings` of `launchSettings.json`. */
export function IisSettingsEditor({
  iis,
  portError,
  onChange,
  t,
}: {
  iis: IisDraft;
  portError: boolean;
  onChange: (iis: IisDraft) => void;
  t: Translate;
}) {
  const id = useId();
  return (
    <>
      <p className="props-note faint">{t('dotnet.properties.iis.note')}</p>
      <Row
        id={`${id}-url`}
        label={t('dotnet.properties.iis.applicationUrl')}
        name="iisExpress.applicationUrl"
        hint={t('dotnet.properties.iis.applicationUrlHint')}
      >
        <input
          id={`${id}-url`}
          className="input mono"
          spellCheck={false}
          value={iis.applicationUrl}
          placeholder="http://localhost:51843"
          onChange={(e) => onChange({ ...iis, applicationUrl: e.target.value })}
        />
      </Row>
      <Row
        id={`${id}-ssl`}
        label={t('dotnet.properties.iis.sslPort')}
        name="iisExpress.sslPort"
        hint={t('dotnet.properties.iis.sslPortHint')}
        error={portError ? t('dotnet.properties.launch.problems.ssl-port') : undefined}
      >
        <input
          id={`${id}-ssl`}
          className="input mono"
          inputMode="numeric"
          value={iis.sslPort}
          aria-invalid={portError}
          placeholder="44372"
          onChange={(e) => onChange({ ...iis, sslPort: e.target.value })}
        />
      </Row>
      <Row
        id={`${id}-anonymous`}
        label={t('dotnet.properties.iis.anonymous')}
        name="anonymousAuthentication"
      >
        <Switch
          id={`${id}-anonymous`}
          on={iis.anonymousAuthentication}
          onChange={(anonymousAuthentication) => onChange({ ...iis, anonymousAuthentication })}
        />
      </Row>
      <Row
        id={`${id}-windows`}
        label={t('dotnet.properties.iis.windows')}
        name="windowsAuthentication"
      >
        <Switch
          id={`${id}-windows`}
          on={iis.windowsAuthentication}
          onChange={(windowsAuthentication) => onChange({ ...iis, windowsAuthentication })}
        />
      </Row>
    </>
  );
}
