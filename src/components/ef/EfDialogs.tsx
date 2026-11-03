// Dialogs of the EF manager (ADR 0018): add a migration, generate a SQL script, scaffold a
// context from a database (decision 20: always a named connection string, so the secret stays in
// appsettings or user secrets), install `dotnet-ef` at the project's EF version. Each one builds
// an `EfOperation` and hands it to `useEf.run` (the Output channel shows the command's output).
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useT } from '../../i18n';
import { contextKey, toolVersionFor } from '../../lib/ef/documents';
import type { EfOperation } from '../../lib/ef/types';
import { joinPath } from '../../lib/tasks';
import { useEf, type EfDialog } from '../../store/ef';
import { useWorkspace } from '../../store/workspace';
import { Modal } from '../Modal';
import { Combobox, Select } from '../Select';
import { Field, Segmented, Switch } from '../ui';

/** Known EF Core providers (NuGet package names) offered by the scaffolding dialog. */
const PROVIDERS = [
  'Microsoft.EntityFrameworkCore.SqlServer',
  'Microsoft.EntityFrameworkCore.Sqlite',
  'Npgsql.EntityFrameworkCore.PostgreSQL',
  'Pomelo.EntityFrameworkCore.MySql',
  'Oracle.EntityFrameworkCore',
];

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const list = (text: string) =>
  text
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);

export default function EfDialogs({ tabId }: { tabId: string }) {
  const dialog = useEf((s) => s.dialog);
  const close = () => useEf.getState().openDialog(null);
  if (!dialog) return null;
  // React tip: `key` starts each dialog with fresh fields.
  const key = JSON.stringify(dialog);
  switch (dialog.kind) {
    case 'add-migration':
      return <AddMigration key={key} tabId={tabId} dialog={dialog} onClose={close} />;
    case 'script':
      return <Script key={key} tabId={tabId} dialog={dialog} onClose={close} />;
    case 'scaffold':
      return <Scaffold key={key} tabId={tabId} dialog={dialog} onClose={close} />;
    case 'install-tool':
      return <InstallTool key={key} tabId={tabId} dialog={dialog} onClose={close} />;
  }
}

function Footer({
  onClose,
  submit,
  disabled,
  form,
}: {
  onClose: () => void;
  submit: string;
  disabled?: boolean;
  form: string;
}) {
  const t = useT();
  return (
    <>
      <button type="button" className="btn" onClick={onClose}>
        {t('common.cancel')}
      </button>
      <button type="submit" form={form} className="btn primary" disabled={disabled}>
        {submit}
      </button>
    </>
  );
}

function AddMigration({
  tabId,
  dialog,
  onClose,
}: {
  tabId: string;
  dialog: Extract<EfDialog, { kind: 'add-migration' }>;
  onClose: () => void;
}) {
  const t = useT();
  const [name, setName] = useState('');
  const [outputDir, setOutputDir] = useState('');
  const valid = IDENTIFIER.test(name);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onClose();
    void useEf.getState().run(tabId, dialog.project, dialog.context, {
      kind: 'migrations-add',
      name,
      outputDir: outputDir.trim() || undefined,
    });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('ef.dialogs.addMigration.title', { context: dialog.context })}
      footer={
        <Footer onClose={onClose} submit={t('ef.addMigration')} disabled={!valid} form="ef-add" />
      }
    >
      <form id="ef-add" className="ef-form" onSubmit={submit}>
        <Field
          label={t('ef.dialogs.addMigration.name')}
          help={name && !valid ? t('ef.dialogs.addMigration.invalid') : undefined}
        >
          <input
            className="input"
            data-autofocus
            value={name}
            placeholder="AddCustomers"
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label={t('ef.dialogs.outputDir')} help={t('ef.dialogs.addMigration.outputHelp')}>
          <input
            className="input"
            value={outputDir}
            placeholder="Migrations"
            onChange={(e) => setOutputDir(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}

function Script({
  tabId,
  dialog,
  onClose,
}: {
  tabId: string;
  dialog: Extract<EfDialog, { kind: 'script' }>;
  onClose: () => void;
}) {
  const t = useT();
  const key = contextKey(dialog.project, dialog.context);
  const migrations = useEf((s) => s.tabs[tabId]?.migrations[key]?.list ?? null);
  const root = useWorkspace((s) => s.tabs.find((x) => x.id === tabId)?.workspace?.root ?? '');
  useEffect(() => {
    if (!migrations) void useEf.getState().loadMigrations(tabId, dialog.project, dialog.context);
  }, [migrations, tabId, dialog.project, dialog.context]);
  const [from, setFrom] = useState('0');
  const [to, setTo] = useState('');
  const [idempotent, setIdempotent] = useState(false);
  const options = useMemo(
    () => (migrations ?? []).map((m) => ({ value: m.id, label: m.name, hint: m.id })),
    [migrations],
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onClose();
    const folder = dialog.project.split('/').slice(0, -1).join('/');
    const name = `${dialog.context}-${from === '0' ? 'start' : from}-${to || 'latest'}.sql`;
    const operation: EfOperation = {
      kind: 'migrations-script',
      from: from === '0' && !to ? undefined : from,
      to: to || undefined,
      idempotent,
      // In the project's `obj/` (ignored by git): the script is opened once written.
      output: joinPath(root, `${folder ? `${folder}/` : ''}obj/ef/${name}`),
    };
    void useEf.getState().run(tabId, dialog.project, dialog.context, operation);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('ef.dialogs.script.title', { context: dialog.context })}
      footer={<Footer onClose={onClose} submit={t('ef.dialogs.script.submit')} form="ef-script" />}
    >
      <form id="ef-script" className="ef-form" onSubmit={submit}>
        <Field label={t('ef.dialogs.script.from')}>
          <Select
            value={from}
            options={[{ value: '0', label: t('ef.dialogs.script.start') }, ...options]}
            onChange={setFrom}
            aria-label={t('ef.dialogs.script.from')}
          />
        </Field>
        <Field label={t('ef.dialogs.script.to')}>
          <Select
            value={to}
            options={[{ value: '', label: t('ef.dialogs.script.latest') }, ...options]}
            onChange={setTo}
            aria-label={t('ef.dialogs.script.to')}
          />
        </Field>
        <label className="ef-option">
          <Switch
            on={idempotent}
            onChange={setIdempotent}
            label={t('ef.dialogs.script.idempotent')}
          />
          {t('ef.dialogs.script.idempotent')}
        </label>
        <p className="faint">{t('ef.dialogs.script.help')}</p>
      </form>
    </Modal>
  );
}

function Scaffold({
  tabId,
  dialog,
  onClose,
}: {
  tabId: string;
  dialog: Extract<EfDialog, { kind: 'scaffold' }>;
  onClose: () => void;
}) {
  const t = useT();
  const discovery = useEf((s) => s.tabs[tabId]?.discovery ?? null);
  const project = discovery?.projects.find((p) => p.path === dialog.project);
  const startup = useEf.getState().startupOf(tabId, dialog.project);
  const startupProject = discovery?.projects.find((p) => p.path === startup);
  // Names of the connection strings of both projects (never their values).
  const names = useMemo(
    () =>
      [
        ...new Set([
          ...(startupProject?.connectionStrings ?? []),
          ...(project?.connectionStrings ?? []),
        ]),
      ].map((n) => `ConnectionStrings:${n}`),
    [project, startupProject],
  );
  const [connection, setConnection] = useState(names[0] ?? '');
  const [provider, setProvider] = useState(project?.providers[0] ?? PROVIDERS[0]);
  const [outputDir, setOutputDir] = useState('Models');
  const [contextDir, setContextDir] = useState('');
  const [contextName, setContextName] = useState('');
  const [tables, setTables] = useState('');
  const [schemas, setSchemas] = useState('');
  const [annotations, setAnnotations] = useState(false);
  const [noOnConfiguring, setNoOnConfiguring] = useState(true);
  const [force, setForce] = useState(false);
  // A whole connection string would put its password on the command line: refused.
  const valid =
    !!connection.trim() &&
    !/[=;]/.test(connection) &&
    !!provider.trim() &&
    (!contextName || IDENTIFIER.test(contextName));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onClose();
    void useEf.getState().run(tabId, dialog.project, null, {
      kind: 'db-context-scaffold',
      connectionName: connection.trim(),
      provider: provider.trim(),
      outputDir: outputDir.trim() || undefined,
      contextDir: contextDir.trim() || undefined,
      contextName: contextName.trim() || undefined,
      tables: list(tables),
      schemas: list(schemas),
      dataAnnotations: annotations,
      noOnConfiguring,
      force,
    });
  };
  return (
    <Modal
      open
      onClose={onClose}
      width={600}
      title={t('ef.dialogs.scaffold.title', { project: project?.name ?? dialog.project })}
      footer={
        <Footer onClose={onClose} submit={t('ef.scaffold')} disabled={!valid} form="ef-scaffold" />
      }
    >
      <form id="ef-scaffold" className="ef-form" onSubmit={submit}>
        <Field
          label={t('ef.dialogs.scaffold.connection')}
          help={
            /[=;]/.test(connection)
              ? t('ef.dialogs.scaffold.notAName')
              : t('ef.dialogs.scaffold.connectionHelp', { startup: startupProject?.name ?? '' })
          }
        >
          <Combobox
            value={connection}
            onChange={setConnection}
            suggestions={names}
            onPick={setConnection}
            placeholder="ConnectionStrings:Shop"
            aria-label={t('ef.dialogs.scaffold.connection')}
          />
        </Field>
        <Field label={t('ef.dialogs.scaffold.provider')}>
          <Combobox
            value={provider}
            onChange={setProvider}
            suggestions={[...new Set([...(project?.providers ?? []), ...PROVIDERS])]}
            onPick={setProvider}
            aria-label={t('ef.dialogs.scaffold.provider')}
          />
        </Field>
        <div className="ef-form-row">
          <Field label={t('ef.dialogs.outputDir')}>
            <input
              className="input"
              value={outputDir}
              onChange={(e) => setOutputDir(e.target.value)}
            />
          </Field>
          <Field label={t('ef.dialogs.scaffold.contextDir')}>
            <input
              className="input"
              value={contextDir}
              placeholder={outputDir}
              onChange={(e) => setContextDir(e.target.value)}
            />
          </Field>
        </div>
        <Field label={t('ef.dialogs.scaffold.contextName')}>
          <input
            className="input"
            value={contextName}
            placeholder="ShopContext"
            onChange={(e) => setContextName(e.target.value)}
          />
        </Field>
        <div className="ef-form-row">
          <Field label={t('ef.dialogs.scaffold.tables')} help={t('ef.dialogs.scaffold.listHelp')}>
            <input
              className="input"
              value={tables}
              placeholder="dbo.Orders, Customers"
              onChange={(e) => setTables(e.target.value)}
            />
          </Field>
          <Field label={t('ef.dialogs.scaffold.schemas')}>
            <input
              className="input"
              value={schemas}
              placeholder="sales"
              onChange={(e) => setSchemas(e.target.value)}
            />
          </Field>
        </div>
        <label className="ef-option">
          <Switch
            on={annotations}
            onChange={setAnnotations}
            label={t('ef.dialogs.scaffold.annotations')}
          />
          {t('ef.dialogs.scaffold.annotations')}
        </label>
        <label className="ef-option">
          <Switch
            on={noOnConfiguring}
            onChange={setNoOnConfiguring}
            label={t('ef.dialogs.scaffold.noOnConfiguring')}
          />
          {t('ef.dialogs.scaffold.noOnConfiguring')}
        </label>
        <label className="ef-option">
          <Switch on={force} onChange={setForce} label={t('ef.dialogs.scaffold.force')} />
          {t('ef.dialogs.scaffold.force')}
        </label>
      </form>
    </Modal>
  );
}

function InstallTool({
  tabId,
  dialog,
  onClose,
}: {
  tabId: string;
  dialog: Extract<EfDialog, { kind: 'install-tool' }>;
  onClose: () => void;
}) {
  const t = useT();
  const project = useEf((s) =>
    s.tabs[tabId]?.discovery?.projects.find((p) => p.path === dialog.project),
  );
  const [version, setVersion] = useState(toolVersionFor(project) ?? '');
  const [scope, setScope] = useState<'local' | 'global'>('local');
  const valid = /^\d+\.\d+\.\d+([-.][\w.]+)?$/.test(version.trim());
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onClose();
    void useEf.getState().run(tabId, dialog.project, null, {
      kind: 'tool-install',
      version: version.trim(),
      global: scope === 'global',
    });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('ef.dialogs.install.title')}
      footer={
        <Footer
          onClose={onClose}
          submit={t('ef.dialogs.install.submit')}
          disabled={!valid}
          form="ef-install"
        />
      }
    >
      <form id="ef-install" className="ef-form" onSubmit={submit}>
        <p>{t('ef.dialogs.install.why', { project: project?.name ?? dialog.project })}</p>
        <Field label={t('ef.dialogs.install.version')} help={t('ef.dialogs.install.versionHelp')}>
          <input
            className="input"
            data-autofocus
            value={version}
            onChange={(e) => setVersion(e.target.value)}
          />
        </Field>
        <Segmented
          value={scope}
          onChange={setScope}
          aria-label={t('ef.dialogs.install.scope')}
          options={[
            { value: 'local', label: t('ef.dialogs.install.local') },
            { value: 'global', label: t('ef.dialogs.install.global') },
          ]}
        />
        <p className="faint">
          {t(scope === 'local' ? 'ef.dialogs.install.localHelp' : 'ef.dialogs.install.globalHelp')}
        </p>
      </form>
    </Modal>
  );
}
