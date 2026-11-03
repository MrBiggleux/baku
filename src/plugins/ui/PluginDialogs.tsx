// Dialogs of the plugin host: approval of a plugin's permissions (when enabling it, or when an
// update asks for more), the OAuth device code (the token itself stays in the engine), and the
// reply to a review comment thread. Loaded when one of them is first needed.
import { Copy, ExternalLink, KeyRound, MessageSquare, ShieldQuestion } from 'lucide-react';
import { useState } from 'react';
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
  return (
    <>
      {approval && <ApprovalDialog />}
      {device && <DeviceDialog />}
      {reply && <ReplyDialog />}
    </>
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
