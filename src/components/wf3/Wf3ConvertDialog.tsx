// "Convert" of the WF3 migration assistant (ADR 0020, WF-M2, decisions W1 and W6 to W8): the
// workflows of a project to convert, the target (plain C#, or CoreWF since WF-M3) and the new
// SDK-style project; then the preview of every generated file in Monaco's diff editor (the
// original on the left), the steps left by hand, and the creation: files written, project added
// to the solution, record updated, project built. Loaded on the first opening (Wf3Host.tsx).
import { AlertTriangle, FileCode2, Workflow } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { describeError } from '../../i18n/errors';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { loadedEditorPort, type DiffView } from '../../lib/ai/editorPort';
import { displayPath, onDisk } from '../../lib/locations';
import type { Wf3Conversion, Wf3ConvertTarget, Wf3Todo } from '../../lib/wf3/conversion';
import {
  TARGET_FRAMEWORKS,
  convertible,
  defaultOutput,
  migrationReport,
  outputProblem,
  packageReferences,
  todosByFile,
} from '../../lib/wf3/convert';
import { toLocation } from '../../lib/wf3/documents';
import { useThemeKind } from '../../hooks/useTheme';
import { useSettings } from '../../store/settings';
import { useWf3, type ConvertDialog } from '../../store/wf3';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Select } from '../Select';
import { Field, Segmented, Spinner } from '../ui';
import { withCode } from '../templates/withCode';
import '../../styles/wf3.css';

export default function Wf3ConvertDialog() {
  const t = useT();
  const dialog = useWf3((s) => s.dialog);
  return (
    <Modal
      open={dialog !== null}
      onClose={useWf3.getState().closeConvert}
      title={t('wf3.convert.title')}
      icon={<Workflow size={16} />}
      width={1180}
      resizable="wf3-convert"
      className="wf3-convert-dialog"
    >
      {/* React tip: a key per opening gives each one a fresh state. */}
      {dialog && (
        <ConvertForm key={`${dialog.project}#${dialog.workflows.join(',')}`} dialog={dialog} />
      )}
    </Modal>
  );
}

type Step = 'settings' | 'generating' | 'preview' | 'creating';

function ConvertForm({ dialog }: { dialog: ConvertDialog }) {
  const t = useT();
  const { tabId, project } = dialog;
  const root = useWorkspace((s) => s.tabs.find((tab) => tab.id === tabId)?.workspace?.root ?? '');
  const read = useWf3((s) => s.tabs[tabId]?.[project]);
  const workflows = useMemo(() => convertible(read?.result?.workflows ?? []), [read]);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(dialog.workflows));
  // The target recommended for the chosen workflows (decision W1): CoreWF when one needs it.
  const [target, setTarget] = useState<Wf3ConvertTarget>(() =>
    (read?.result?.workflows ?? []).some(
      (w) => dialog.workflows.includes(w.fullName) && w.recommended === 'corewf',
    )
      ? 'corewf'
      : 'csharp',
  );
  const absoluteProject = `${root.replace(/[\\/]+$/, '')}/${project}`;
  const [output, setOutput] = useState(() => defaultOutput(absoluteProject));
  const [step, setStep] = useState<Step>('settings');
  const [error, setError] = useState<unknown>(null);
  const [conversion, setConversion] = useState<Wf3Conversion | null>(null);
  const [addToSolution, setAddToSolution] = useState(true);
  const problem = outputProblem(output, root);

  const generate = async () => {
    setStep('generating');
    setError(null);
    try {
      const result = await backend.wf3Convert({
        project: absoluteProject,
        workflows: [...chosen],
        target,
        output,
      });
      setConversion(result);
      setStep('preview');
    } catch (e) {
      setError(e);
      setStep('settings');
    }
  };

  if (step === 'preview' || step === 'creating')
    return (
      <Preview
        tabId={tabId}
        root={root}
        project={project}
        conversion={conversion!}
        addToSolution={addToSolution}
        onAddToSolution={setAddToSolution}
        creating={step === 'creating'}
        onBack={() => setStep('settings')}
        onCreate={async (report) => {
          setStep('creating');
          const ok = await useWf3
            .getState()
            .apply(tabId, project, conversion!, report, addToSolution);
          if (ok) useWf3.getState().closeConvert();
          else setStep('preview');
        }}
      />
    );

  const setField = (key: keyof typeof output, value: string) =>
    setOutput((o) => ({ ...o, [key]: value }));
  return (
    <div className="wf3-convert">
      <fieldset className="wf3-convert-workflows">
        <legend>{t('wf3.convert.workflows')}</legend>
        {workflows.map((w) => (
          <label key={w.fullName} className="wf3-convert-check">
            <input
              type="checkbox"
              checked={chosen.has(w.fullName)}
              onChange={(e) =>
                setChosen((c) => {
                  const next = new Set(c);
                  if (e.target.checked) next.add(w.fullName);
                  else next.delete(w.fullName);
                  return next;
                })
              }
            />
            <span className="wf3-row-name">{w.name}</span>
            <span className="wf3-chip">{t(`wf3.kinds.${w.kind}`)}</span>
            <span className={`wf3-target ${w.recommended}`}>
              {t('wf3.recommended', { target: t(`wf3.targets.${w.recommended}`) })}
            </span>
          </label>
        ))}
      </fieldset>
      <div className="field">
        <span className="field-label">{t('wf3.convert.target')}</span>
        <Segmented
          aria-label={t('wf3.convert.target')}
          value={target}
          options={[
            { value: 'csharp', label: t('wf3.targets.csharp') },
            { value: 'corewf', label: t('wf3.targets.corewf') },
          ]}
          onChange={setTarget}
        />
        <p className="faint wf3-convert-help">
          {withCode(t(target === 'csharp' ? 'wf3.convert.csharpHelp' : 'wf3.convert.corewfHelp'))}
        </p>
      </div>
      <div className="wf3-convert-grid">
        <Field label={t('wf3.convert.name')}>
          <input
            className="input mono"
            value={output.name}
            spellCheck={false}
            aria-invalid={problem === 'name'}
            onChange={(e) => setField('name', e.target.value)}
          />
        </Field>
        <Field label={t('wf3.convert.namespace')}>
          <input
            className="input mono"
            value={output.rootNamespace}
            spellCheck={false}
            aria-invalid={problem === 'namespace'}
            onChange={(e) => setField('rootNamespace', e.target.value)}
          />
        </Field>
        <Field label={t('wf3.convert.directory')} help={t('wf3.convert.directoryHelp')}>
          <input
            className="input mono"
            value={toLocation(root, output.directory)}
            spellCheck={false}
            aria-invalid={problem === 'outside'}
            onChange={(e) =>
              setField(
                'directory',
                `${root.replace(/[\\/]+$/, '')}/${e.target.value.replace(/^\/+/, '')}`,
              )
            }
          />
        </Field>
        <div className="field">
          <span className="field-label">{t('wf3.convert.framework')}</span>
          <Select
            aria-label={t('wf3.convert.framework')}
            value={output.targetFramework}
            options={TARGET_FRAMEWORKS.map((f) => ({ value: f, label: f }))}
            onChange={(v) => setField('targetFramework', v)}
          />
        </div>
      </div>
      {problem && (
        <p className="wf3-error" role="alert">
          <AlertTriangle size={13} /> {t(`wf3.convert.problems.${problem}`)}
        </p>
      )}
      {!!error && (
        <p className="wf3-error" role="alert">
          <AlertTriangle size={13} /> {t('wf3.convert.failed')} {describeError(error, t)}
        </p>
      )}
      <p className="faint wf3-convert-help">{t('wf3.convert.nothingWritten')}</p>
      <div className="wf3-convert-actions">
        <button type="button" className="btn ghost" onClick={useWf3.getState().closeConvert}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={!chosen.size || !!problem || step === 'generating'}
          onClick={() => void generate()}
        >
          {step === 'generating' && <Spinner />} {t('wf3.convert.generate')}
        </button>
      </div>
    </div>
  );
}

function Preview({
  tabId,
  root,
  project,
  conversion,
  addToSolution,
  onAddToSolution,
  creating,
  onBack,
  onCreate,
}: {
  tabId: string;
  root: string;
  project: string;
  conversion: Wf3Conversion;
  addToSolution: boolean;
  onAddToSolution(on: boolean): void;
  creating: boolean;
  onBack(): void;
  onCreate(report: string): void;
}) {
  const t = useT();
  const language = useSettings((s) => s.language);
  const light = useThemeKind() === 'light';
  const files = conversion.files;
  const [selected, setSelected] = useState(files[0]?.path ?? '');
  const file = files.find((f) => f.path === selected) ?? files[0];
  const todos = useMemo(() => todosByFile(conversion, root), [conversion, root]);
  const allTodos = conversion.workflows.flatMap((w) => w.todos);
  const packages = useMemo(() => packageReferences(conversion.project.text), [conversion]);
  const container = useRef<HTMLDivElement>(null);
  const view = useRef<DiffView | null>(null);
  const originals = useRef(new Map<string, string>());
  const solution = useWorkspace(
    (s) => !!s.tabs.find((tab) => tab.id === tabId)?.workspace?.path.match(/\.slnx?$/i),
  );

  const todoText = (todo: Wf3Todo) =>
    t(`wf3.todos.${todo.code}` as 'wf3.todos.host', { detail: todo.detail ?? '' }) || todo.code;
  const report = () =>
    migrationReport(
      conversion,
      project,
      {
        title: t('wf3.report.title'),
        intro: (source, target, date) =>
          t('wf3.report.intro', {
            source,
            target,
            date,
            kind: t(`wf3.targets.${conversion.target}`),
          }),
        workflow: (name) => t('wf3.report.workflow', { name }),
        files: t('wf3.report.files'),
        todos: t('wf3.report.todos'),
        none: t('wf3.report.none'),
        todo: todoText,
        findings: t('wf3.report.persistedTitle'),
        persisted: t('wf3.report.persisted'),
      },
      new Date().toLocaleDateString(language),
    );

  // The diff of the selected file: its original (read once) against the generated text.
  useEffect(() => {
    if (!file || !container.current) return;
    let cancelled = false;
    void (async () => {
      const source = file.source;
      let original = source ? originals.current.get(source) : '';
      if (source && original === undefined) {
        original = await backend
          .readFile(...onDisk(root, toLocation(root, source)))
          .then((f) => f.text)
          .catch(() => '');
        originals.current.set(source, original);
      }
      // The diff editor is the editor's: loaded with the editor area (as the AI chat does).
      const port =
        loadedEditorPort() ?? (await import('../editor/EditorArea').then(() => loadedEditorPort()));
      if (cancelled || !port || !container.current) return;
      if (view.current) view.current.update(original ?? '', file.text, file.path);
      else
        view.current = port.createDiff(
          container.current,
          { original: original ?? '', modified: file.text, path: file.path },
          { fontSize: 12.5, inline: false },
        );
    })();
    return () => {
      cancelled = true;
    };
  }, [file, root, light]);
  // The diff editor goes with the preview.
  useEffect(() => {
    return () => {
      view.current?.dispose();
      view.current = null;
    };
  }, []);

  const fileTodos = file ? (todos.get(toLocation(root, file.path)) ?? []) : [];
  const count = files.length + 2;
  return (
    <div className="wf3-convert-preview">
      <div className="wf3-convert-columns">
        <aside className="wf3-convert-files">
          <h3>{t('wf3.convert.files', { count })}</h3>
          <ul
            role="listbox"
            aria-label={t('wf3.convert.filesLabel')}
            aria-activedescendant={file ? `wf3-file-${files.indexOf(file)}` : undefined}
            tabIndex={0}
            onKeyDown={(e) => {
              const index = file ? files.indexOf(file) : 0;
              const next =
                e.key === 'ArrowDown'
                  ? Math.min(files.length - 1, index + 1)
                  : e.key === 'ArrowUp'
                    ? Math.max(0, index - 1)
                    : -1;
              if (next < 0) return;
              e.preventDefault();
              setSelected(files[next].path);
            }}
          >
            {files.map((f) => {
              const n = todos.get(toLocation(root, f.path))?.length ?? 0;
              return (
                <li
                  key={f.path}
                  id={`wf3-file-${files.indexOf(f)}`}
                  role="option"
                  aria-selected={f === file}
                  className={f === file ? 'selected' : undefined}
                  onClick={() => setSelected(f.path)}
                >
                  <FileCode2 size={13} aria-hidden />
                  <span className="ellipsis">{f.path.replace(/^.*[\\/]/, '')}</span>
                  <span className="faint">{t(`wf3.convert.kinds.${f.kind}`)}</span>
                  {n > 0 && (
                    <span className="wf3-warnings">
                      <AlertTriangle size={11} aria-hidden /> {n}
                    </span>
                  )}
                </li>
              );
            })}
            <li className="faint" role="option" aria-disabled aria-selected={false}>
              <FileCode2 size={13} aria-hidden />
              <span className="ellipsis">{conversion.project.path.replace(/^.*[\\/]/, '')}</span>
            </li>
            <li className="faint" role="option" aria-disabled aria-selected={false}>
              <FileCode2 size={13} aria-hidden /> <span>MIGRATION.md</span>
            </li>
          </ul>
          <p className="faint wf3-convert-help">
            {t('wf3.convert.where', {
              folder: displayPath(
                toLocation(root, conversion.project.path).replace(/\/[^/]*$/, ''),
              ),
            })}
          </p>
        </aside>
        <section className="wf3-convert-diff">
          <div ref={container} className="wf3-diff" />
          {fileTodos.length > 0 && (
            <ul className="wf3-findings wf3-convert-todos">
              {fileTodos.map((todo) => (
                <li key={`${todo.line}-${todo.code}`} className="warning">
                  <AlertTriangle size={13} aria-hidden />
                  <span>
                    <button
                      type="button"
                      className="link-btn wf3-mono"
                      onClick={() => view.current?.reveal(todo.line)}
                    >
                      {t('wf3.convert.line', { line: todo.line })}
                    </button>{' '}
                    {withCode(todoText(todo))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {packages.length > 0 && (
        <p className="faint wf3-convert-summary">
          {withCode(
            t('wf3.convert.packages', { list: packages.map((p) => `\`${p}\``).join(', ') }),
          )}
        </p>
      )}
      <p className="wf3-convert-summary">
        {allTodos.length
          ? withCode(t('wf3.convert.todosCount', { count: allTodos.length }))
          : t('wf3.convert.noTodos')}
      </p>
      <div className="wf3-convert-actions">
        {solution && (
          <label className="rename-file-label wf3-convert-check">
            <input
              type="checkbox"
              checked={addToSolution}
              disabled={creating}
              onChange={(e) => onAddToSolution(e.target.checked)}
            />
            {t('wf3.convert.addToSolution')}
          </label>
        )}
        <span className="wf3-spacer" />
        <button type="button" className="btn ghost" disabled={creating} onClick={onBack}>
          {t('wf3.convert.back')}
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={creating}
          onClick={() => onCreate(report())}
        >
          {creating && <Spinner />} {t('wf3.convert.create', { count })}
        </button>
      </div>
    </div>
  );
}
