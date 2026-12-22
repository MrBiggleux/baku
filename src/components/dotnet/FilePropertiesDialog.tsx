// Properties of a file of a project, as Visual Studio's and Rider's: build action, copy to the
// output directory, name of an embedded resource (shown as the code that reads it), custom tool.
// The host reads them from the MSBuild evaluation and writes only what changed.
import { Copy, ExternalLink, FileCog } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { useT, type MessageKey } from '../../i18n';
import { backend } from '../../lib/backend';
import { baseName } from '../../lib/explorerTree';
import { copyText } from '../../lib/fileActions';
import {
  EMBEDDED,
  fileEdit,
  fileForm,
  resourceName,
  type FileForm,
} from '../../lib/fileProperties';
import { fileName, insideRoot } from '../../lib/projectProperties';
import type { FileProperties } from '../../lib/types';
import { useDotnet } from '../../store/dotnet';
import { useEditors } from '../../store/editors';
import { useProjectDialogs, type FileTarget } from '../../store/projectDialogs';
import { attempt, errorText, notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Select } from '../Select';
import { Spinner } from '../ui';

const FORM_ID = 'file-properties-form';

/** Build actions with a sentence that says what they do (`dotnet.file.actions.*`). */
const EXPLAINED = [
  'None',
  'Compile',
  'Content',
  'EmbeddedResource',
  'AdditionalFiles',
  'Resource',
  'Page',
  'ApplicationDefinition',
] as const;
const COPIES = ['Never', 'PreserveNewest', 'Always'] as const;

export function FilePropertiesDialog() {
  const target = useProjectDialogs((s) => s.file);
  // The last target stays shown during the closing animation.
  const [shown, setShown] = useState<FileTarget | null>(target);
  // React tip: a key that changes at each opening gives a fresh window: what was typed then
  // cancelled does not come back when the same file is opened again.
  const [opening, setOpening] = useState(0);
  if (target && target !== shown) {
    setShown(target);
    setOpening(opening + 1);
  }
  if (!shown) return null;
  return <FileWindow key={opening} target={shown} open={!!target} />;
}

function FileWindow({ target, open }: { target: FileTarget; open: boolean }) {
  const t = useT();
  const { tabId, project, file } = target;
  const name = baseName(file);
  const workspace = useWorkspace((s) => s.tabs.find((tab) => tab.id === tabId)?.workspace);
  const [props, setProps] = useState<FileProperties | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [form, setForm] = useState<FileForm | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => useProjectDialogs.getState().close();

  useEffect(() => {
    if (!workspace) return;
    let cancelled = false;
    backend.fileProperties(tabId, workspace.path, project, file).then(
      (loaded) => {
        if (cancelled) return;
        setProps(loaded);
        setForm(fileForm(loaded));
        setFailure(null);
      },
      (error: unknown) => !cancelled && setFailure(error),
    );
    return () => {
      cancelled = true;
    };
    // React tip: only the workspace file matters here; a reloaded workspace object (same path)
    // must not throw away what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, workspace?.path, project, file]);

  const edit = props && form && fileEdit(fileForm(props), form);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!workspace || !form || busy) return;
    if (!edit) {
      close();
      return;
    }
    setBusy(true);
    const result = await attempt(t('dotnet.file.saveFailed', { name }), () =>
      backend.setFileProperties(tabId, workspace.path, project, file, edit),
    );
    setBusy(false);
    if (!result) return;
    useDotnet.getState().evaluate(tabId, workspace, true);
    notify.flash(t('dotnet.file.saved', { name }));
    close();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={t('dotnet.file.title', { name })}
      icon={<FileCog size={18} />}
      width={620}
      className="file-properties"
      footer={
        <>
          <button type="button" className="btn ghost" onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="submit" form={FORM_ID} className="btn primary" disabled={!form || busy}>
            {t('dotnet.properties.save')}
          </button>
        </>
      }
    >
      {props && form ? (
        <form id={FORM_ID} onSubmit={(e) => void save(e)}>
          <FileFields
            props={props}
            form={form}
            onChange={(patch) => setForm({ ...form, ...patch })}
          />
          <Source
            props={props}
            onOpen={(path) => {
              const relative = insideRoot(workspace?.root ?? '', path);
              if (!relative) return;
              close();
              useEditors.getState().open(tabId, relative, { pin: true, focus: true });
            }}
          />
        </form>
      ) : failure ? (
        <p role="alert" className="faint">
          {t('dotnet.file.readFailed')} — {errorText(failure)}
        </p>
      ) : (
        <p className="props-loading faint">
          <Spinner /> {t('dotnet.file.loading')}
        </p>
      )}
    </Modal>
  );
}

/** A row of the window: label (with the MSBuild name), control and help. */
function Row({
  id,
  label,
  msbuild,
  help,
  children,
}: {
  id: string;
  label: string;
  msbuild?: string;
  help?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="props-row">
      <label className="props-label" htmlFor={id}>
        {label}
        {msbuild && <span className="props-name mono faint">{msbuild}</span>}
      </label>
      <div className="props-control">
        {children}
        {help && <span className="props-hint faint">{help}</span>}
      </div>
    </div>
  );
}

function FileFields({
  props,
  form,
  onChange,
}: {
  props: FileProperties;
  form: FileForm;
  onChange: (patch: Partial<FileForm>) => void;
}) {
  const t = useT();
  const id = useId();
  const included = form.buildAction !== '';
  const embedded = form.buildAction === EMBEDDED;
  const explained = EXPLAINED.find((a) => a === form.buildAction);
  const resource = resourceName(props, form);
  const code = resource && `GetManifestResourceStream("${resource}")`;
  const known = COPIES.find((c) => c === form.copy);

  return (
    <>
      <Row
        id={`${id}-action`}
        label={t('dotnet.file.buildAction')}
        help={
          included
            ? explained && t(`dotnet.file.actions.${explained}` satisfies MessageKey)
            : t('dotnet.file.excludedHelp')
        }
      >
        <Select
          id={`${id}-action`}
          aria-label={t('dotnet.file.buildAction')}
          value={form.buildAction}
          onChange={(buildAction) => onChange({ buildAction })}
          options={[
            ...props.actions.map((action) => ({ value: action, label: action })),
            '-',
            { value: '', label: t('dotnet.file.excluded') },
          ]}
        />
      </Row>
      <Row
        id={`${id}-copy`}
        label={t('dotnet.file.copy')}
        msbuild="CopyToOutputDirectory"
        help={embedded && form.copy === 'Never' ? t('dotnet.file.copyEmbedded') : undefined}
      >
        <Select
          id={`${id}-copy`}
          aria-label={t('dotnet.file.copy')}
          value={form.copy}
          disabled={!included}
          onChange={(copy) => onChange({ copy })}
          options={[
            ...COPIES.map((copy) => ({
              value: copy as string,
              label: t(`dotnet.file.copies.${copy}`),
            })),
            // A value of a newer MSBuild, or an expression: shown as it is.
            ...(known ? [] : [{ value: form.copy, label: form.copy }]),
          ]}
        />
      </Row>
      {/* React tip: `AnimatePresence` keeps the section mounted while its exit animation runs. */}
      <AnimatePresence initial={false}>
        {embedded && (
          <motion.div
            key="resource"
            className="file-resource"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            <Row id={`${id}-name`} label={t('dotnet.file.resourceName')} msbuild="LogicalName">
              <input
                id={`${id}-name`}
                className="input mono"
                value={form.logicalName}
                spellCheck={false}
                placeholder={props.defaultManifestName ?? ''}
                onChange={(e) => onChange({ logicalName: e.target.value })}
              />
              {code ? (
                <span className="file-resource-code">
                  <code className="mono">{code}</code>
                  <button
                    type="button"
                    className="icon-btn small"
                    aria-label={t('dotnet.file.copyCode')}
                    data-tip={t('dotnet.file.copyCode')}
                    onClick={() => copyText(code, t('dotnet.file.codeCopied'))}
                  >
                    <Copy size={13} />
                  </button>
                </span>
              ) : (
                <span className="props-hint faint">{t('dotnet.file.resourceUnknown')}</span>
              )}
            </Row>
          </motion.div>
        )}
      </AnimatePresence>
      <Row
        id={`${id}-tool`}
        label={t('dotnet.file.generator')}
        msbuild="Generator"
        help={t('dotnet.file.generatorHelp')}
      >
        <input
          id={`${id}-tool`}
          className="input mono"
          value={form.generator}
          disabled={!included}
          spellCheck={false}
          onChange={(e) => onChange({ generator: e.target.value })}
        />
      </Row>
      {(form.generator || form.namespace) && (
        <Row
          id={`${id}-namespace`}
          label={t('dotnet.file.namespace')}
          msbuild="CustomToolNamespace"
        >
          <input
            id={`${id}-namespace`}
            className="input mono"
            value={form.namespace}
            disabled={!included}
            spellCheck={false}
            onChange={(e) => onChange({ namespace: e.target.value })}
          />
        </Row>
      )}
    </>
  );
}

/** Project, path, parent file, and what includes the file in the project. */
function Source({ props, onOpen }: { props: FileProperties; onOpen: (path: string) => void }) {
  const t = useT();
  const { origin } = props;
  const opens = (origin.kind === 'project' || origin.kind === 'import') && origin.file;
  const text = {
    project: t('dotnet.file.origin.project', {
      file: fileName(props.project),
      line: String(origin.line ?? ''),
    }),
    import: t('dotnet.file.origin.import', { file: fileName(origin.file) }),
    sdk: t('dotnet.file.origin.sdk'),
    none: t('dotnet.file.origin.none'),
    global: '',
    environment: '',
  }[origin.kind];
  return (
    <dl className="file-source">
      <dt>{t('dotnet.file.project')}</dt>
      <dd>{fileName(props.project)}</dd>
      <dt>{t('dotnet.file.path')}</dt>
      <dd className="mono">{props.file}</dd>
      {props.dependentUpon && (
        <>
          <dt>{t('dotnet.file.dependentUpon')}</dt>
          <dd className="mono">{props.dependentUpon}</dd>
        </>
      )}
      <dt>{t('dotnet.file.includedBy')}</dt>
      <dd>
        {opens ? (
          <button
            type="button"
            className={`origin-badge ${origin.kind}`}
            onClick={() => onOpen(opens)}
          >
            {text}
            <ExternalLink size={11} aria-hidden />
          </button>
        ) : (
          <span className={`origin-badge ${origin.kind}`}>{text}</span>
        )}
      </dd>
    </dl>
  );
}
