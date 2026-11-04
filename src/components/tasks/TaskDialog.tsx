// Editor of a custom task (issue #22): name, command, arguments, folder, environment and how its
// output is read. Saved in the workspace (`.baku/tasks.json`) by store/tasks.ts.
import { ListPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useT } from '../../i18n';
import {
  formatArgs,
  formatEnv,
  newTaskId,
  parseArgs,
  parseEnv,
  TASK_PROFILES,
  type TaskProfile,
} from '../../lib/tasks';
import type { CustomTask } from '../../lib/types';
import { Modal } from '../Modal';
import { Select } from '../Select';
import { Field } from '../ui';

interface TaskDialogProps {
  /** The task to edit; `null`: a new one. */
  task: CustomTask | null;
  /** The other tasks (unique ids). */
  tasks: readonly CustomTask[];
  onSave: (task: CustomTask) => void;
  onClose: () => void;
}

export function TaskDialog({ task, tasks, onSave, onClose }: TaskDialogProps) {
  const t = useT();
  // React tip: the form keeps its own state (texts as typed); the task is built on save only.
  const [name, setName] = useState(task?.name ?? '');
  const [command, setCommand] = useState(task?.command ?? '');
  const [args, setArgs] = useState(formatArgs(task?.args ?? []));
  const [cwd, setCwd] = useState(task?.cwd ?? '');
  const [env, setEnv] = useState(formatEnv(task?.env ?? {}));
  const [profile, setProfile] = useState<TaskProfile | 'auto'>(
    (task?.profile as TaskProfile | undefined) ?? 'auto',
  );
  const [error, setError] = useState(false);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!name.trim() || !command.trim()) {
      setError(true);
      return;
    }
    onSave({
      id: task?.id ?? newTaskId(name, tasks),
      name: name.trim(),
      command: command.trim(),
      args: parseArgs(args),
      cwd: cwd.trim(),
      env: parseEnv(env),
      ...(profile === 'auto' ? {} : { profile }),
    });
  };

  return (
    <Modal
      open
      icon={<ListPlus size={18} />}
      title={t(task ? 'tasks.editor.editTitle' : 'tasks.editor.newTitle')}
      onClose={onClose}
      width={560}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" onClick={() => submit()}>
            {t('tasks.editor.save')}
          </button>
        </>
      }
    >
      <form className="task-editor" onSubmit={submit}>
        <div className="row">
          <Field label={t('tasks.editor.name')}>
            <input
              className="input"
              data-autofocus
              value={name}
              placeholder={t('tasks.editor.namePlaceholder')}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label={t('tasks.editor.command')}>
            <input
              className="input mono"
              value={command}
              placeholder={t('tasks.editor.commandPlaceholder')}
              onChange={(e) => setCommand(e.target.value)}
              spellCheck={false}
            />
          </Field>
        </div>
        <Field label={t('tasks.editor.args')} help={t('tasks.editor.argsHint')}>
          <input
            className="input mono"
            value={args}
            placeholder={t('tasks.editor.argsPlaceholder')}
            onChange={(e) => setArgs(e.target.value)}
            spellCheck={false}
          />
        </Field>
        <div className="row">
          <Field label={t('tasks.editor.cwd')} help={t('tasks.editor.cwdHint')}>
            <input
              className="input mono"
              value={cwd}
              placeholder={t('tasks.editor.cwdPlaceholder')}
              onChange={(e) => setCwd(e.target.value)}
              spellCheck={false}
            />
          </Field>
          <div className="field">
            <span className="field-label">{t('tasks.editor.profile')}</span>
            <Select<TaskProfile | 'auto'>
              aria-label={t('tasks.editor.profile')}
              value={profile}
              options={[
                { value: 'auto', label: t('tasks.editor.profiles.auto') },
                ...TASK_PROFILES.map((p) => ({ value: p, label: t(`tasks.editor.profiles.${p}`) })),
              ]}
              onChange={setProfile}
            />
          </div>
        </div>
        <Field label={t('tasks.editor.env')} help={t('tasks.editor.envHint')}>
          <textarea
            className="textarea"
            value={env}
            placeholder="ASPNETCORE_ENVIRONMENT=Development"
            onChange={(e) => setEnv(e.target.value)}
            spellCheck={false}
          />
        </Field>
        {error && (
          <p className="task-editor-error" role="alert">
            {t('tasks.editor.required')}
          </p>
        )}
        {/* Enter in a field saves, as the button of the footer. */}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
