// AI chat panel (issue #58, docs/AI.md): a dockable panel, loaded on first display (never at
// start-up). Off by default: until AI is turned on in Settings › AI, it only says so, and nothing
// is ever sent. Then: the conversation of the active tab (store/aiChat.ts), its history per
// workspace, the composer with its context chips, and the review of the proposed edits.
import { History, MessageSquarePlus, Settings, ShieldOff, Sparkles, Trash2 } from 'lucide-react';
import { useEffect } from 'react';
import { knownModels } from '@bestiaire/ai';
import { useLocale, useT } from '../../i18n';
import { openMenuBelow } from '../../lib/contextMenu';
import { useAi, missingFor, modelOf, openAiSettings } from '../../store/ai';
import { useAiSettings } from '../../store/aiSettings';
import { useAiChat, useAiDialogs, useAiHistory, useAiReview, useTabChat } from '../../store/aiChat';
import { useActiveTab } from '../../store/workspace';
import type { PanelProps } from '../dock/panels';
import { Empty } from '../ui';
import { AiProviderMark } from './AiProviderMark';
import { ChatView } from './ChatView';
import AiDiffDialog from './AiDiffDialog';
import { Composer } from './Composer';
import ContextPicker from './ContextPicker';
import SpecReviewSetup from './SpecReviewSetup';
import SpecReviewView from './SpecReviewView';
import '../../styles/ai.css';

export default function AiPanel(_props: PanelProps) {
  const t = useT();
  const enabled = useAiSettings((s) => s.enabled);
  const policy = useAi((s) => s.policy);
  const load = useAi((s) => s.load);
  const tab = useActiveTab();
  const reviewing = useAiReview((s) => s.loaded);
  const picking = useAiDialogs((s) =>
    s.picker ? `${s.picker.tabId}/${s.picker.source.pluginId}/${s.picker.source.provider}` : null,
  );
  const settingUp = useAiDialogs((s) => !!s.setup);

  useEffect(() => {
    if (enabled && !policy) void load();
  }, [enabled, policy, load]);

  let body;
  if (policy?.disabled)
    body = (
      <Empty icon={<ShieldOff size={26} />} title={t('ai.panel.policyTitle')}>
        <p>{t('ai.panel.policyText')}</p>
      </Empty>
    );
  else if (!enabled)
    body = (
      <Empty icon={<Sparkles size={26} />} title={t('ai.panel.offTitle')}>
        <p>{t('ai.panel.offText')}</p>
        <button type="button" className="btn primary" onClick={openAiSettings}>
          <Settings size={14} /> {t('ai.panel.turnOn')}
        </button>
      </Empty>
    );
  else if (!tab.workspace)
    body = (
      <Empty icon={<Sparkles size={26} />} title={t('ai.panel.noWorkspace')}>
        <p>{t('ai.panel.noWorkspaceText')}</p>
      </Empty>
    );
  else body = <Chat key={tab.id} tabId={tab.id} />;

  return (
    <div className="ai-panel">
      {body}
      {/* The review window; Monaco's diff editor itself is loaded with the first review. */}
      {reviewing && <AiDiffDialog />}
      {/* Documents of the plugins and the spec coverage review (issue #64). */}
      {picking && <ContextPicker key={picking} />}
      {settingUp && <SpecReviewSetup />}
      <SpecReviewView />
    </div>
  );
}

/** The chat of a tab: toolbar, conversation, composer. */
function Chat({ tabId }: { tabId: string }) {
  const chat = useTabChat(tabId);
  // React tip: a store is never written during a render; the tab's chat (its last
  // conversation, from the history) is created by an effect, then read by the selector.
  useEffect(() => {
    useAiChat.getState().ensure(tabId);
  }, [tabId]);
  if (!chat) return null;
  return (
    <>
      <Toolbar tabId={tabId} />
      <SetupBanner />
      <ChatView tabId={tabId} />
      <Composer tabId={tabId} />
    </>
  );
}

/** Provider and model, history, new conversation, settings. */
function Toolbar({ tabId }: { tabId: string }) {
  const t = useT();
  const locale = useLocale();
  const provider = useAiSettings((s) => s.provider);
  const model = useAiSettings((s) => modelOf(s, provider));
  const busy = useAiChat((s) => !!s.tabs[tabId]?.busy);
  const workspace = useActiveTab().workspace?.path ?? '';
  const current = useAiChat((s) => s.tabs[tabId]?.conversation.id);

  const history = (button: HTMLElement, keyboard: boolean) => {
    const list = useAiHistory.getState().byWorkspace[workspace] ?? [];
    const date = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
    openMenuBelow(
      button,
      [
        `#${t('ai.history.title')}`,
        ...(list.length
          ? list.map((c) => ({
              label: c.title || t('ai.history.untitled'),
              tip: date.format(c.updatedAt),
              disabled: busy || c.id === current,
              onClick: () => useAiChat.getState().open(tabId, c.id),
            }))
          : [{ label: t('ai.history.empty'), disabled: true }]),
        '-',
        {
          label: t('ai.history.clear'),
          icon: <Trash2 size={14} />,
          danger: true,
          disabled: !list.length || busy,
          onClick: () => useAiChat.getState().clearHistory(tabId),
        },
      ],
      keyboard,
    );
  };

  return (
    <div className="ai-toolbar">
      <button
        type="button"
        className="ai-model"
        data-tip={t('ai.panel.changeModel')}
        onClick={openAiSettings}
      >
        <AiProviderMark provider={provider} />
        <span className="ellipsis">
          {knownModels(provider).find((m) => m.id === model)?.name ||
            model ||
            t(`ai.providers.${provider}`)}
        </span>
      </button>
      <span className="grow" />
      <button
        type="button"
        className="icon-btn small"
        aria-label={t('ai.history.title')}
        data-tip={t('ai.history.title')}
        onClick={(e) => history(e.currentTarget, e.detail === 0)}
      >
        <History size={14} />
      </button>
      <button
        type="button"
        className="icon-btn small"
        aria-label={t('ai.panel.newChat')}
        data-tip={t('ai.panel.newChat')}
        disabled={busy}
        onClick={() => useAiChat.getState().newChat(tabId)}
      >
        <MessageSquarePlus size={14} />
      </button>
      <button
        type="button"
        className="icon-btn small"
        aria-label={t('ai.panel.settings')}
        data-tip={t('ai.panel.settings')}
        onClick={openAiSettings}
      >
        <Settings size={14} />
      </button>
    </div>
  );
}

/** What the chosen provider still needs (a key, the Copilot CLI, an address, a model). */
function SetupBanner() {
  const t = useT();
  const provider = useAiSettings((s) => s.provider);
  const settings = useAiSettings();
  const policy = useAi((s) => s.policy);
  const keys = useAi((s) => s.keys);
  const copilot = useAi((s) => s.copilot);
  const loadCopilot = useAi((s) => s.loadCopilot);
  useEffect(() => {
    if (provider === 'copilot' && !copilot) void loadCopilot();
  }, [provider, copilot, loadCopilot]);
  if (!policy || !keys || (provider === 'copilot' && !copilot)) return null;
  const missing = missingFor(provider, settings, { policy, keys, copilot });
  if (!missing) return null;
  return (
    <div className="ai-banner" role="status">
      <span>{t(`ai.panel.missing.${missing}`, { provider: t(`ai.providers.${provider}`) })}</span>
      <button type="button" className="btn small" onClick={openAiSettings}>
        {t('ai.panel.setUp')}
      </button>
    </div>
  );
}
