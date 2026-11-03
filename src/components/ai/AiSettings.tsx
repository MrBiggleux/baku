// Settings › AI (issue #58). From Gitsune d1e8270 `src/components/dialogs/AiSettings.tsx`;
// differences: English comments, Baku's settings store (store/aiSettings.ts) and texts (`ai`
// zone), the kit's catalogue and contract (`@bestiaire/ai`, `backend.ai`), prices formatted by
// `formatPrice`, the workstation policy (`BAKU_AI`) shown, redaction and context switches, no
// MCP servers.
import {
  Check,
  CircleAlert,
  CircleCheck,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  LogIn,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  AI_PROVIDERS,
  COMPATIBLE_EXAMPLES,
  COPILOT_AUTO,
  COPILOT_INSTALL_URL,
  DEFAULT_LOCAL_URL,
  formatPrice,
  knownModels,
  LOCAL_SERVERS,
  localServerOf,
  providerInfo,
  type AiKeyedService,
  type AiProvider,
  type DeviceCode,
} from '@bestiaire/ai';
import { useLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { hasKey, localUrlOf, modelOf, useAi } from '../../store/ai';
import { useAiSettings } from '../../store/aiSettings';
import { errorText, notify } from '../../store/toasts';
import { Combobox, Select } from '../Select';
import { Setting, Spinner, Switch } from '../ui';
import { PatternList } from '../settings/PatternList';
import { DEFAULT_AI_EXCLUSIONS } from '../../lib/ai/exclusions';
import { AiProviderMark } from './AiProviderMark';
import '../../styles/ai.css';

const openLink = (url: string) => void backend.openUrl(url);

export default function AiSettings() {
  const t = useT();
  const enabled = useAiSettings((s) => s.enabled);
  const provider = useAiSettings((s) => s.provider);
  const redact = useAiSettings((s) => s.redact);
  const exclusions = useAiSettings((s) => s.exclusions);
  const autoContext = useAiSettings((s) => s.autoContext);
  const set = useAiSettings((s) => s.set);
  const policy = useAi((s) => s.policy);
  const load = useAi((s) => s.load);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="settings-section ai-settings">
      <p className="section-desc">{t('ai.settings.intro')}</p>
      {policy?.disabled && (
        <p className="ai-policy" role="status">
          <ShieldOff size={14} /> {t('ai.settings.policyOff')}
        </p>
      )}
      {policy?.localOnly && (
        <p className="ai-policy" role="status">
          <ShieldCheck size={14} /> {t('ai.settings.policyLocal')}
        </p>
      )}
      <Setting title={t('ai.settings.enabled')} desc={t('ai.settings.enabledDesc')}>
        <Switch
          label={t('ai.settings.enabled')}
          on={enabled}
          disabled={!!policy?.disabled}
          onChange={(on) => set({ enabled: on })}
        />
      </Setting>
      {enabled && !policy?.disabled && (
        <>
          <Setting title={t('ai.settings.provider')} desc={t('ai.settings.providerDesc')}>
            <Select<AiProvider>
              className="settings-select ai-select"
              value={provider}
              onChange={(next) => set({ provider: next })}
              aria-label={t('ai.settings.provider')}
              options={AI_PROVIDERS.map((p) => ({
                value: p,
                label: t(`ai.providers.${p}`),
                icon: <AiProviderMark provider={p} />,
                disabled: !!policy?.localOnly && p !== 'local',
              }))}
            />
          </Setting>
          {provider === 'copilot' ? (
            <CopilotSettings />
          ) : provider === 'local' ? (
            <LocalSettings />
          ) : provider === 'compatible' ? (
            <CompatibleSettings />
          ) : (
            <KeyedSettings key={provider} provider={provider} />
          )}
          <Setting title={t('ai.settings.redact')} desc={t('ai.settings.redactDesc')}>
            <Switch
              label={t('ai.settings.redact')}
              on={redact}
              onChange={(on) => set({ redact: on })}
            />
          </Setting>
          <Setting title={t('ai.settings.autoContext')} desc={t('ai.settings.autoContextDesc')}>
            <Switch
              label={t('ai.settings.autoContext')}
              on={autoContext}
              onChange={(on) => set({ autoContext: on })}
            />
          </Setting>
          {/* Issue #72: files the AI never reads nor receives. */}
          <PatternList
            label={t('languages.ai.title')}
            help={t('languages.ai.help')}
            value={exclusions}
            placeholder={DEFAULT_AI_EXCLUSIONS.join('\n')}
            onChange={(patterns) => set({ exclusions: patterns })}
          />
        </>
      )}
    </div>
  );
}

const setModel = (provider: AiProvider, model: string) =>
  useAiSettings.getState().set({
    models: { ...useAiSettings.getState().models, [provider]: model },
  });

/** A provider with an API key: model and key. */
function KeyedSettings({ provider }: { provider: AiKeyedService }) {
  const t = useT();
  const locale = useLocale();
  const model = useAiSettings((s) => modelOf(s, provider));
  const keys = useAi((s) => s.keys);
  const load = useAi((s) => s.load);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'save' | 'verify' | 'remove' | null>(null);
  const info = providerInfo(provider);
  const saved = hasKey(keys, provider);
  const typed = key.trim();
  const tier = knownModels(provider).find((m) => m.id === model)?.tier;

  /** React tip: one function for the three buttons, `busy` says which one runs. */
  const run = async (kind: 'save' | 'verify' | 'remove', action: () => Promise<string>) => {
    setBusy(kind);
    try {
      notify.success(await action());
    } catch (error) {
      notify.error(
        t(kind === 'verify' ? 'ai.settings.checkFailed' : 'ai.settings.saveFailed'),
        error,
      );
    } finally {
      setBusy(null);
      void load();
    }
  };
  const save = () =>
    run('save', async () => {
      await backend.ai.setKey(provider, typed);
      setKey('');
      return t('ai.settings.saved');
    });
  const verify = () =>
    run('verify', async () => {
      await backend.ai.check(provider, typed || null);
      return t('ai.settings.verified');
    });
  const remove = () =>
    run('remove', async () => {
      await backend.ai.setKey(provider, null);
      return t('ai.settings.removed');
    });

  return (
    <>
      <Setting
        title={t('ai.settings.model')}
        desc={`${tier ? `${t(`ai.settings.tiers.${tier}`)}. ` : ''}${t('ai.settings.modelDesc')}`}
      >
        <Select
          className="settings-select ai-select"
          value={model}
          onChange={(id) => setModel(provider, id)}
          aria-label={t('ai.settings.model')}
          options={knownModels(provider).map((m) => ({
            value: m.id,
            label: m.name,
            hint: formatPrice(m, locale),
          }))}
        />
      </Setting>
      <div className="setting column">
        <div>
          <div>{t('ai.settings.key')}</div>
          <div className="desc">
            {saved ? (
              <span className="ai-badge ok">
                <Check size={11} /> {t('ai.settings.keySaved')}
              </span>
            ) : (
              t('ai.settings.keyDesc')
            )}
          </div>
        </div>
        <form
          className="ai-input-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed) void save();
          }}
        >
          <div className="ai-input-icon">
            <KeyRound size={14} aria-hidden />
            <input
              className="input mono"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              placeholder={info.keyPlaceholder ?? ''}
              aria-label={t('ai.settings.key')}
              onChange={(e) => setKey(e.target.value)}
            />
          </div>
          <button type="submit" className="btn primary" disabled={!typed || !!busy}>
            {busy === 'save' ? <Spinner /> : <Check size={14} />} {t('ai.settings.save')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={(!typed && !saved) || !!busy}
            onClick={() => void verify()}
          >
            {busy === 'verify' ? <Spinner /> : <ShieldCheck size={14} />} {t('ai.settings.verify')}
          </button>
        </form>
        <div className="ai-key-actions">
          {info.keysUrl && (
            <button type="button" className="btn ghost" onClick={() => openLink(info.keysUrl!)}>
              <ExternalLink size={14} /> {t('ai.settings.createKey')}
            </button>
          )}
          {saved && (
            <button
              type="button"
              className="btn ghost danger-text"
              disabled={!!busy}
              onClick={() => void remove()}
            >
              {busy === 'remove' ? <Spinner /> : <Trash2 size={14} />} {t('ai.settings.remove')}
            </button>
          )}
        </div>
      </div>
    </>
  );
}

/** GitHub Copilot: its CLI (installed?), its sign-in to a GitHub account, and the model. */
function CopilotSettings() {
  const t = useT();
  const copilot = useAi((s) => s.copilot);
  const loadCopilot = useAi((s) => s.loadCopilot);
  const model = useAiSettings((s) => s.models.copilot ?? COPILOT_AUTO);
  const [detecting, setDetecting] = useState(false);
  const [logging, setLogging] = useState(false);
  // Code to type on GitHub ("device code" flow), while the sign-in waits.
  const [device, setDevice] = useState<DeviceCode | null>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    void loadCopilot();
  }, [loadCopilot]);

  const detect = async () => {
    setDetecting(true);
    await loadCopilot();
    setDetecting(false);
  };
  const copyCode = (code: string) => {
    void navigator.clipboard.writeText(code);
    notify.flash(t('ai.copilot.codeCopied'));
  };
  const login = async () => {
    setLogging(true);
    cancelled.current = false;
    try {
      // The code is copied and GitHub's page opened at once: only pasting is left.
      await backend.ai.copilotLogin((code) => {
        setDevice(code);
        copyCode(code.code);
        openLink(code.url);
      });
      notify.success(t('ai.copilot.loggedIn'));
    } catch (error) {
      if (!cancelled.current) notify.error(t('ai.copilot.loginFailed'), error);
    } finally {
      setDevice(null);
      await loadCopilot();
      setLogging(false);
    }
  };
  const cancelLogin = () => {
    cancelled.current = true;
    void backend.ai.copilotLoginCancel();
  };

  const installed = !!copilot?.installed;
  const auth = installed ? (copilot?.auth ?? null) : null;
  const authDesc = !auth
    ? t('ai.copilot.notConnected')
    : auth.source === 'env'
      ? t('ai.copilot.viaEnv', { variable: auth.detail ?? '' })
      : auth.source === 'gh'
        ? t('ai.copilot.viaGh', { login: auth.login ?? '' })
        : t('ai.copilot.viaLogin', { login: auth.login ?? '' });
  return (
    <>
      <Setting
        title={t('ai.copilot.cli')}
        desc={
          !copilot
            ? t('ai.copilot.detecting')
            : installed
              ? t('ai.copilot.installed', { version: copilot.version ?? '' })
              : t('ai.copilot.missing')
        }
      >
        <div className="ai-row">
          {copilot && !installed && (
            <button type="button" className="btn" onClick={() => openLink(COPILOT_INSTALL_URL)}>
              <Download size={14} /> {t('ai.copilot.install')}
            </button>
          )}
          <button
            type="button"
            className="btn ghost"
            disabled={detecting}
            onClick={() => void detect()}
          >
            {detecting ? <Spinner /> : <RefreshCw size={14} />} {t('ai.copilot.detect')}
          </button>
        </div>
      </Setting>
      <Setting title={t('ai.copilot.login')} desc={authDesc}>
        <div className="ai-row">
          {installed && (
            <span className={`ai-badge ${auth ? 'ok' : 'warn'}`}>
              {auth ? <CircleCheck size={12} /> : <CircleAlert size={12} />}{' '}
              {auth?.login
                ? `@${auth.login}`
                : t(auth ? 'ai.copilot.connected' : 'ai.copilot.disconnected')}
            </span>
          )}
          <button
            type="button"
            className={`btn${auth ? ' ghost' : ''}`}
            disabled={!installed || logging}
            onClick={() => void login()}
          >
            {logging ? <Spinner /> : <LogIn size={14} />}{' '}
            {t(auth ? 'ai.copilot.switchAccount' : 'ai.copilot.loginButton')}
          </button>
        </div>
      </Setting>
      {logging && (
        <div className="ai-device" role="status" aria-live="polite">
          {device ? (
            <>
              <div className="ai-row">
                <strong>{t('ai.copilot.deviceTitle')}</strong>
                <code className="ai-device-code">{device.code}</code>
              </div>
              <p className="desc faint">{t('ai.copilot.deviceHint')}</p>
            </>
          ) : (
            <p className="desc faint">{t('ai.copilot.loggingIn')}</p>
          )}
          <div className="ai-row">
            {device && (
              <>
                <button type="button" className="btn" onClick={() => copyCode(device.code)}>
                  <Copy size={14} /> {t('ai.copilot.copyCode')}
                </button>
                <button type="button" className="btn" onClick={() => openLink(device.url)}>
                  <ExternalLink size={14} /> {t('ai.copilot.openDevice')}
                </button>
              </>
            )}
            <span className="grow" />
            <Spinner />
            <button type="button" className="btn ghost" onClick={cancelLogin}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
      <Setting title={t('ai.settings.model')} desc={t('ai.copilot.modelDesc')}>
        <Combobox
          className="input mono"
          style={{ width: 240 }}
          value={model}
          suggestions={[COPILOT_AUTO]}
          placeholder={COPILOT_AUTO}
          spellCheck={false}
          aria-label={t('ai.settings.model')}
          onChange={(value) => setModel('copilot', value.trim())}
        />
      </Setting>
      <p className="desc faint ai-note">{t('ai.copilot.note')}</p>
    </>
  );
}

/** A local server: being tested, reachable (its models) or failing. */
type LocalCheck =
  { kind: 'checking' } | { kind: 'ok'; models: string[] } | { kind: 'error'; message: string };

/** Delay before testing an address being typed. */
const CHECK_DELAY = 600;

/**
 * A local model (LM Studio, Ollama, Jan, llama.cpp…): server, address of its API and model,
 * chosen among those the server offers. No key: nothing leaves the machine.
 */
function LocalSettings() {
  const t = useT();
  const typedUrl = useAiSettings((s) => s.localUrl);
  const url = localUrlOf({ localUrl: typedUrl });
  const model = useAiSettings((s) => s.models.local ?? '');
  const set = useAiSettings((s) => s.set);
  const [check, setCheck] = useState<LocalCheck>({ kind: 'checking' });
  // React tip: a counter in a ref drops the answer of an outdated test (address changed
  // meanwhile) without a render.
  const latest = useRef(0);
  // Server changed in the list: its first model replaces the one of the former server.
  const switched = useRef(false);

  const run = async (endpoint: string, announce: boolean) => {
    const id = ++latest.current;
    setCheck({ kind: 'checking' });
    try {
      const models = await backend.ai.models({ provider: 'local', model: '', endpoint }, null);
      if (id !== latest.current) return;
      setCheck({ kind: 'ok', models });
      const current = useAiSettings.getState().models.local?.trim();
      if (models[0] && (!current || (switched.current && !models.includes(current))))
        setModel('local', models[0]);
      switched.current = false;
      if (announce) notify.success(t('ai.local.connected', { count: models.length }));
    } catch (error) {
      if (id !== latest.current) return;
      setCheck({ kind: 'error', message: errorText(error) });
    }
  };

  // The address is tested when shown and after each change (delayed: not one request per key).
  useEffect(() => {
    const timer = setTimeout(() => void run(url, false), CHECK_DELAY);
    return () => clearTimeout(timer);
    // `run` changes on every render; only the address starts a test again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const server = localServerOf(url);
  const models = check.kind === 'ok' ? check.models : [];
  const unknownModel = check.kind === 'ok' && !!model.trim() && !models.includes(model.trim());

  return (
    <>
      <Setting title={t('ai.local.server')} desc={t('ai.local.serverDesc')}>
        <Select<string>
          className="settings-select ai-select"
          value={server?.id ?? 'custom'}
          onChange={(id) => {
            const preset = LOCAL_SERVERS.find((s) => s.id === id);
            if (!preset) return;
            switched.current = true;
            set({ localUrl: preset.url });
          }}
          aria-label={t('ai.local.server')}
          options={[
            ...LOCAL_SERVERS.map((s) => ({ value: s.id, label: s.name, hint: s.url })),
            { value: 'custom', label: t('ai.local.custom') },
          ]}
        />
      </Setting>
      <div className="setting column">
        <div>
          <div>{t('ai.local.url')}</div>
          <div className="desc">
            {check.kind === 'checking' ? (
              t('ai.local.checking')
            ) : check.kind === 'ok' ? (
              <span className="ai-badge ok">
                <Check size={11} /> {t('ai.local.reachable', { count: check.models.length })}
              </span>
            ) : (
              <span className="ai-error">
                <CircleAlert size={12} /> {check.message}
              </span>
            )}
          </div>
        </div>
        <form
          className="ai-input-row"
          onSubmit={(e) => {
            e.preventDefault();
            void run(url, true);
          }}
        >
          <div className="ai-input-icon">
            <Link2 size={14} aria-hidden />
            <input
              className="input mono"
              value={typedUrl}
              spellCheck={false}
              autoComplete="off"
              placeholder={DEFAULT_LOCAL_URL}
              aria-label={t('ai.local.url')}
              onChange={(e) => set({ localUrl: e.target.value })}
            />
          </div>
          <button type="submit" className="btn" disabled={check.kind === 'checking'}>
            {check.kind === 'checking' ? <Spinner /> : <PlugZap size={14} />} {t('ai.local.test')}
          </button>
        </form>
        {server && (
          <div className="ai-key-actions">
            <button type="button" className="btn ghost" onClick={() => openLink(server.site)}>
              <ExternalLink size={14} /> {t('ai.local.download', { name: server.name })}
            </button>
          </div>
        )}
      </div>
      <Setting
        title={t('ai.settings.model')}
        desc={
          unknownModel
            ? t('ai.local.unknownModel')
            : check.kind === 'ok' && !models.length
              ? t('ai.local.noModels')
              : t('ai.local.modelDesc')
        }
      >
        <Combobox
          className="input mono"
          style={{ width: 240 }}
          value={model}
          suggestions={models}
          placeholder={t('ai.local.modelPlaceholder')}
          spellCheck={false}
          aria-label={t('ai.settings.model')}
          onChange={(value) => setModel('local', value.trim())}
        />
      </Setting>
      <p className="desc faint ai-note">{t('ai.local.note')}</p>
    </>
  );
}

/**
 * An OpenAI-compatible endpoint (Azure OpenAI, Mistral, OpenRouter, a company gateway…):
 * address, personal key (in the keychain, like the others) and model, chosen among its own.
 */
function CompatibleSettings() {
  const t = useT();
  const url = useAiSettings((s) => s.compatibleUrl);
  const model = useAiSettings((s) => s.models.compatible ?? '');
  const set = useAiSettings((s) => s.set);
  const keys = useAi((s) => s.keys);
  const load = useAi((s) => s.load);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null);
  // Models read at the last test (nothing is asked of the endpoint without "Test").
  const [models, setModels] = useState<string[] | null>(null);
  const saved = hasKey(keys, 'compatible');
  const typed = key.trim();

  const run = async (kind: 'save' | 'test' | 'remove', action: () => Promise<string>) => {
    setBusy(kind);
    try {
      notify.success(await action());
    } catch (error) {
      notify.error(
        t(kind === 'test' ? 'ai.compatible.testFailed' : 'ai.settings.saveFailed'),
        error,
      );
    } finally {
      setBusy(null);
      void load();
    }
  };
  const save = () =>
    run('save', async () => {
      await backend.ai.setKey('compatible', typed);
      setKey('');
      return t('ai.settings.saved');
    });
  const test = () =>
    run('test', async () => {
      const list = await backend.ai.models(
        { provider: 'compatible', model: '', endpoint: url.trim() },
        typed || null,
      );
      setModels(list);
      if (list[0] && !useAiSettings.getState().models.compatible?.trim())
        setModel('compatible', list[0]);
      return t('ai.compatible.connected', { count: list.length });
    });
  const remove = () =>
    run('remove', async () => {
      await backend.ai.setKey('compatible', null);
      return t('ai.settings.removed');
    });

  return (
    <>
      <div className="setting column">
        <div>
          <div>{t('ai.local.url')}</div>
          <div className="desc">{t('ai.compatible.urlDesc')}</div>
          <div className="desc faint">
            {t('ai.compatible.examples', { list: COMPATIBLE_EXAMPLES.join(' · ') })}
          </div>
        </div>
        <div className="ai-input-icon">
          <Link2 size={14} aria-hidden />
          <input
            className="input mono"
            value={url}
            spellCheck={false}
            autoComplete="off"
            placeholder={COMPATIBLE_EXAMPLES[0]}
            aria-label={t('ai.local.url')}
            onChange={(e) => set({ compatibleUrl: e.target.value })}
          />
        </div>
      </div>
      <div className="setting column">
        <div>
          <div>{t('ai.settings.key')}</div>
          <div className="desc">
            {saved ? (
              <span className="ai-badge ok">
                <Check size={11} /> {t('ai.settings.keySaved')}
              </span>
            ) : (
              t('ai.settings.keyDesc')
            )}
          </div>
        </div>
        <form
          className="ai-input-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed) void save();
          }}
        >
          <div className="ai-input-icon">
            <KeyRound size={14} aria-hidden />
            <input
              className="input mono"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              placeholder="sk-…"
              aria-label={t('ai.settings.key')}
              onChange={(e) => setKey(e.target.value)}
            />
          </div>
          <button type="submit" className="btn primary" disabled={!typed || !!busy}>
            {busy === 'save' ? <Spinner /> : <Check size={14} />} {t('ai.settings.save')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={!url.trim() || (!typed && !saved) || !!busy}
            onClick={() => void test()}
          >
            {busy === 'test' ? <Spinner /> : <PlugZap size={14} />} {t('ai.local.test')}
          </button>
        </form>
        {saved && (
          <div className="ai-key-actions">
            <button
              type="button"
              className="btn ghost danger-text"
              disabled={!!busy}
              onClick={() => void remove()}
            >
              {busy === 'remove' ? <Spinner /> : <Trash2 size={14} />} {t('ai.settings.remove')}
            </button>
          </div>
        )}
      </div>
      <Setting title={t('ai.settings.model')} desc={t('ai.compatible.modelDesc')}>
        <Combobox
          className="input mono"
          style={{ width: 240 }}
          value={model}
          suggestions={models ?? []}
          placeholder={t('ai.local.modelPlaceholder')}
          spellCheck={false}
          aria-label={t('ai.settings.model')}
          onChange={(value) => setModel('compatible', value.trim())}
        />
      </Setting>
      <p className="desc faint ai-note">{t('ai.compatible.note')}</p>
    </>
  );
}
