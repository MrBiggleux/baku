// Dialogs of the plugin host: approval of a plugin's permissions (when enabling it, or when an
// update asks for more), the OAuth device code (the token itself stays in the engine), the
// reply to a review comment thread, and a plugin's `window.pick` / `window.input` (API 1.1).
// Loaded when one of them is first needed.
import {
  Copy,
  ExternalLink,
  KeyRound,
  ListFilter,
  MessageSquare,
  PencilLine,
  ShieldQuestion,
} from 'lucide-react';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { Modal } from '../../components/Modal';
import { pluginName } from '../model';
import { usePluginDialogs, usePlugins } from '../store';
import { PermissionList } from './PluginsSettings';
import './plugins.css';

export default function PluginDialogs() {
  const approval = usePluginDialogs((s) => s.approval);
  const device = usePluginDialogs((s) => s.device);
  const reply = usePluginDialogs((s) => s.reply);
  const pick = usePluginDialogs((s) => s.pick);
  const input = usePluginDialogs((s) => s.input);
  return (
    <>
      {approval && <ApprovalDialog />}
      {device && <DeviceDialog />}
      {reply && <ReplyDialog />}
      {/* React tip: a `key` per request starts each dialog with a fresh state. */}
      {pick && <PickDialog key={`${pick.pluginId}:${pick.title}`} />}
      {input && <InputDialog key={`${input.pluginId}:${input.title}`} />}
    </>
  );
}

/** `window.pick`: a list with a filter field, the arrows to move, Enter to choose. */
function PickDialog() {
  const t = useT();
  const pick = usePluginDialogs((s) => s.pick)!;
  const [filter, setFilter] = useState('');
  const [active, setActive] = useState(0);
  const shown = useMemo(() => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    return pick.items.filter((item) => {
      const text = `${item.label} ${item.description ?? ''}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [pick.items, filter]);
  const current = Math.min(active, Math.max(0, shown.length - 1));
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') setActive(Math.min(current + 1, shown.length - 1));
    else if (e.key === 'ArrowUp') setActive(Math.max(current - 1, 0));
    else if (e.key === 'Enter' && shown[current]) pick.resolve(shown[current].id);
    else return;
    e.preventDefault();
  };
  return (
    <Modal
      open
      onClose={() => pick.resolve(null)}
      title={pick.title}
      icon={<ListFilter size={18} />}
      width={520}
      className="plugin-pick"
    >
      <input
        className="input"
        data-autofocus
        role="combobox"
        aria-expanded
        aria-controls="plugin-pick-list"
        aria-activedescendant={shown[current] ? `plugin-pick-${current}` : undefined}
        aria-label={pick.placeholder ?? t('plugins.pick.filter')}
        placeholder={pick.placeholder ?? t('plugins.pick.filter')}
        value={filter}
        onChange={(e) => {
          setFilter(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <ul id="plugin-pick-list" role="listbox" className="plugin-pick-list">
        {shown.length === 0 && <li className="faint">{t('plugins.pick.none')}</li>}
        {shown.slice(0, 500).map((item, index) => (
          <li
            key={item.id}
            id={`plugin-pick-${index}`}
            role="option"
            aria-selected={index === current}
            className={index === current ? 'active' : undefined}
            onMouseEnter={() => setActive(index)}
            onClick={() => pick.resolve(item.id)}
          >
            <span>{item.label}</span>
            {item.description && <span className="faint">{item.description}</span>}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/** `window.input`: one line, or a text area (Ctrl+Enter sends). */
function InputDialog() {
  const t = useT();
  const input = usePluginDialogs((s) => s.input)!;
  const [text, setText] = useState(input.value ?? '');
  const ok = () => input.resolve(text);
  return (
    <Modal
      open
      onClose={() => input.resolve(null)}
      title={input.title}
      icon={<PencilLine size={18} />}
      width={input.multiline ? 560 : 460}
      className="plugin-input"
      footer={
        <>
          <button type="button" className="btn" onClick={() => input.resolve(null)}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" disabled={!text.trim()} onClick={ok}>
            {input.confirmLabel ?? t('plugins.input.ok')}
          </button>
        </>
      }
    >
      <label className="field">
        {input.prompt && <span>{input.prompt}</span>}
        {input.multiline ? (
          <textarea
            className="input"
            data-autofocus
            rows={8}
            placeholder={input.placeholder}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim()) {
                e.preventDefault();
                ok();
              }
            }}
          />
        ) : (
          <input
            className="input"
            data-autofocus
            placeholder={input.placeholder}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && text.trim()) {
                e.preventDefault();
                ok();
              }
            }}
          />
        )}
      </label>
    </Modal>
  );
}

function ApprovalDialog() {
  const t = useT();
  const language = useSettings((s) => s.language);
  const approval = usePluginDialogs((s) => s.approval)!;
  const { info } = approval;
  const name = pluginName(info, language);
  return (
    <Modal
      open
      onClose={() => approval.resolve(false)}
      title={t('plugins.approve.title', { name })}
      icon={<ShieldQuestion size={18} />}
      width={520}
      footer={
        <>
          <button type="button" className="btn" onClick={() => approval.resolve(false)}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            data-autofocus
            onClick={() => approval.resolve(true)}
          >
            {t('plugins.approve.confirm')}
          </button>
        </>
      }
    >
      <p>
        {t(info.approved ? 'plugins.approve.update' : 'plugins.approve.intro', {
          name,
          version: info.manifest.version,
        })}
      </p>
      <PermissionList info={info} />
      <p className="desc">{t('plugins.approve.note')}</p>
    </Modal>
  );
}

function DeviceDialog() {
  const t = useT();
  const language = useSettings((s) => s.language);
  const device = usePluginDialogs((s) => s.device)!;
  const info = usePlugins((s) => s.list.plugins.find((p) => p.manifest.id === device.pluginId));
  const url = device.start.verificationUriComplete ?? device.start.verificationUri;
  return (
    <Modal
      open
      onClose={device.cancel}
      title={t('plugins.device.title', {
        name: info ? pluginName(info, language) : device.pluginId,
      })}
      icon={<KeyRound size={18} />}
      width={460}
      footer={
        <button type="button" className="btn" onClick={device.cancel}>
          {device.state === 'waiting' ? t('common.cancel') : t('common.close')}
        </button>
      }
    >
      {device.state === 'done' ? (
        <p role="status">{t('plugins.device.done')}</p>
      ) : device.state === 'failed' ? (
        <p role="alert">{t('plugins.device.failed')}</p>
      ) : (
        <>
          <p>{t('plugins.device.intro', { host: new URL(device.start.verificationUri).host })}</p>
          <div className="device-code" aria-label={t('plugins.device.code')}>
            {device.start.userCode}
          </div>
          <div className="plugins-toolbar">
            <button
              type="button"
              className="btn small"
              onClick={() =>
                void navigator.clipboard
                  ?.writeText(device.start.userCode)
                  .then(() => notify.flash(t('plugins.device.copied')))
              }
            >
              <Copy size={13} aria-hidden /> {t('plugins.device.copy')}
            </button>
            <button
              type="button"
              className="btn small primary"
              data-autofocus
              onClick={() => void backend.openUrl(url)}
            >
              <ExternalLink size={13} aria-hidden /> {t('plugins.device.open')}
            </button>
          </div>
          <p className="desc" role="status">
            {t('plugins.device.waiting')}
          </p>
        </>
      )}
    </Modal>
  );
}

function ReplyDialog() {
  const t = useT();
  const reply = usePluginDialogs((s) => s.reply)!;
  const [text, setText] = useState('');
  const close = () => usePluginDialogs.setState({ reply: null });
  const send = async () => {
    const manager = await import('../manager');
    try {
      await manager.pluginRequest(reply.pluginId, 'onCommand:reply', (r) =>
        r.request('comments.reply', { thread: reply.thread.id, text }, { timeoutMs: 0 }),
      );
      close();
    } catch (e) {
      notify.error(t('plugins.reply.failed'), e);
    }
  };
  return (
    <Modal
      open
      onClose={close}
      title={t('plugins.reply.title', { path: reply.thread.path, line: reply.thread.line })}
      icon={<MessageSquare size={18} />}
      width={520}
      className="plugin-reply"
      footer={
        <>
          <button type="button" className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!text.trim()}
            onClick={() => void send()}
          >
            {t('plugins.reply.send')}
          </button>
        </>
      }
    >
      <textarea
        className="input"
        data-autofocus
        aria-label={t('plugins.reply.text')}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </Modal>
  );
}
