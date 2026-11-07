// "New file" dialog of the explorer (issue #31): a name and a template (C# types with the
// namespace of their folder, Razor view, TypeScript, Angular component, JSON, Markdown, empty
// file). The new file opens in the editor, pinned. Loaded on its first opening (App.tsx).
import { FilePlus } from 'lucide-react';
import { useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useThemeKind } from '../../hooks/useTheme';
import { useT } from '../../i18n';
import { createFiles, siblingsOf } from '../../lib/fileActions';
import { validateName } from '../../lib/fileOps';
import { fileIconName, fileIconUrl } from '../../lib/fileIcons';
import { displayPath } from '../../lib/locations';
import {
  FILE_TEMPLATES,
  namespaceFor,
  planFiles,
  projectOf,
  templateOf,
  usesFileScopedNamespace,
  type TemplateId,
} from '../../lib/fileTemplates';
import { useDotnet } from '../../store/dotnet';
import { useNewFile, type NewFileTarget } from '../../store/newFile';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Field } from '../ui';
import '../../styles/explorer.css';

/** A file name showing the icon of each template (Material Icon Theme). */
const SAMPLE: Record<TemplateId, string> = {
  class: 'a.cs',
  interface: 'a.cs',
  record: 'a.cs',
  enum: 'a.cs',
  struct: 'a.cs',
  razor: 'a.cshtml',
  typescript: 'a.ts',
  angular: 'a.component.ts',
  react: 'a.tsx',
  reactHook: 'a.ts',
  reactContext: 'a.tsx',
  angularjs: 'a.js',
  json: 'a.json',
  markdown: 'a.md',
  sketch: 'a.ino',
  empty: 'a.txt',
};

/** Id of the form, for the submit button of the window's footer. */
const FORM_ID = 'new-file-form';

export default function NewFileDialog() {
  const t = useT();
  const target = useNewFile((s) => s.target);
  const close = () => useNewFile.getState().close();
  // React tip: the form is keyed by its target, so each opening starts with a fresh state.
  return (
    <Modal
      open={target !== null}
      onClose={close}
      title={t('explorer.newFile.title')}
      icon={<FilePlus size={18} />}
      width={560}
      className="new-file"
      footer={
        <>
          <button type="button" className="btn ghost" onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="submit" form={FORM_ID} className="btn primary">
            {t('explorer.newFile.create')}
          </button>
        </>
      }
    >
      {target && <NewFileForm key={`${target.tabId}\n${target.dir}`} target={target} />}
    </Modal>
  );
}

function NewFileForm({ target }: { target: NewFileTarget }) {
  const t = useT();
  const light = useThemeKind() === 'light';
  const { tabId, dir } = target;
  const workspace = useWorkspace((s) => s.tabs.find((tab) => tab.id === tabId)?.workspace);
  const project = useMemo(
    () => (workspace ? projectOf(workspace.solution.nodes, dir) : undefined),
    [workspace, dir],
  );
  // Narrow selector: the evaluation of this project only (root namespace, language version).
  const evaluated = useDotnet((s) => (project ? s.tabs[tabId]?.projects[project.path] : undefined));
  const csharp = useMemo(() => {
    const projectName =
      project?.path
        .split('/')
        .pop()
        ?.replace(/\.[^.]+$/, '') ?? '';
    const rootNamespace = evaluated?.rootNamespace || projectName;
    return {
      namespace: project ? namespaceFor(rootNamespace, project.folders) : '',
      fileScoped: usesFileScopedNamespace(evaluated?.langVersion, evaluated?.targetFrameworks),
    };
  }, [project, evaluated]);

  const [name, setName] = useState('');
  const [template, setTemplate] = useState<TemplateId>(
    project?.kind === 'c-sharp' ? 'class' : 'empty',
  );
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);

  const files = useMemo(() => planFiles(template, name, csharp), [template, name, csharp]);
  // The first segment is what appears in the folder: the file, or the Angular component's folder.
  const created = files[0].path.split('/')[0];
  const error = validateName(name.trim() ? created : '', siblingsOf(tabId, dir));
  const shownError = error && (tried || error !== 'empty') ? error : null;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (error || busy) return;
    setBusy(true);
    const ok = await createFiles(tabId, dir, files);
    setBusy(false);
    if (ok) useNewFile.getState().close();
  };

  // Keyboard of the template list (a radio group): arrows move and choose, as native radios.
  const onTemplateKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const index = FILE_TEMPLATES.findIndex((tp) => tp.id === template);
    const next = FILE_TEMPLATES[(index + step + FILE_TEMPLATES.length) % FILE_TEMPLATES.length];
    setTemplate(next.id);
    e.currentTarget.querySelector<HTMLElement>(`[data-template="${next.id}"]`)?.focus();
  };

  const isCSharp = !!templateOf(template).csharp;
  return (
    <form id={FORM_ID} className="new-file-form" onSubmit={(e) => void submit(e)}>
      <p className="new-file-where faint">
        {t('explorer.newFile.location', { folder: displayPath(dir) || t('explorer.newFile.root') })}
      </p>
      <Field
        label={t('explorer.newFile.name')}
        help={
          shownError ? (
            <span className="new-file-error" role="alert">
              {t(`explorer.nameErrors.${shownError}`, { name: created })}
            </span>
          ) : (template === 'angular' || template === 'react') && name.trim() ? (
            t('explorer.newFile.angularFolder', { folder: created })
          ) : template === 'sketch' && name.trim() ? (
            t('explorer.newFile.sketchFolder', { folder: files[0].path.split('/')[0] })
          ) : isCSharp && csharp.namespace ? (
            t('explorer.newFile.namespace', { namespace: csharp.namespace })
          ) : undefined
        }
      >
        <input
          className="input mono"
          data-autofocus
          value={name}
          placeholder={files[0].path.split('/').pop()}
          aria-invalid={!!shownError}
          spellCheck={false}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <div className="field">
        <span className="field-label" id={`new-file-templates-${tabId}`}>
          {t('explorer.newFile.template')}
        </span>
        <div
          className="new-file-templates"
          role="radiogroup"
          aria-labelledby={`new-file-templates-${tabId}`}
          onKeyDown={onTemplateKey}
        >
          {FILE_TEMPLATES.map(({ id }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === template}
              tabIndex={id === template ? 0 : -1}
              data-template={id}
              className={`new-file-template${id === template ? ' selected' : ''}`}
              onClick={() => setTemplate(id)}
              onDoubleClick={() => void submit()}
            >
              <img src={fileIconUrl(fileIconName(SAMPLE[id], false), light)} alt="" width={16} />
              {t(`explorer.newFile.templates.${id}`)}
            </button>
          ))}
        </div>
      </div>
    </form>
  );
}
