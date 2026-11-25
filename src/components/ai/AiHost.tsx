// AI chat (issue #58): its commands in the palette, shown only once AI is turned on. Nothing of
// the chat is loaded before a command runs or the panel is shown (the store and the kit come
// with them, React tip: a dynamic `import()`).
import {
  Activity,
  FlaskConical,
  GitCommitHorizontal,
  Lightbulb,
  Bug,
  MessageSquarePlus,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { createElement, useEffect } from 'react';
import type { Translate } from '../../i18n';
import type { ChatAction } from '../../lib/ai/chat';
import { registerCommands, type Command } from '../../lib/commands';
import { useAiSettings } from '../../store/aiSettings';
import { useLayout } from '../../store/layout';
import { useWorkspace } from '../../store/workspace';

const ICONS: Record<ChatAction, typeof Wrench> = {
  explain: Lightbulb,
  fix: Wrench,
  tests: FlaskConical,
  commit: GitCommitHorizontal,
  output: Sparkles,
  stack: Bug,
  profile: Activity,
};

const activeTab = () => {
  const { tabs, activeId } = useWorkspace.getState();
  return tabs.find((tab) => tab.id === activeId);
};
const usable = () => useAiSettings.getState().enabled && !!activeTab()?.workspace;

function registerAiCommands() {
  const group = (t: Translate) => t('ai.group');
  return registerCommands(
    ...(Object.keys(ICONS) as ChatAction[]).map((action): Command => ({
      id: `ai.${action}`,
      label: (t) => t(`ai.actions.${action}.command`),
      group,
      icon: createElement(ICONS[action], { size: 15 }),
      enabled: usable,
      run: async () => {
        const tab = activeTab();
        if (!tab) return;
        const { runAction } = await import('./aiEntry');
        await runAction(tab.id, action);
      },
    })),
    {
      id: 'ai.newChat',
      label: (t) => t('ai.panel.newChat'),
      group,
      icon: createElement(MessageSquarePlus, { size: 15 }),
      enabled: usable,
      run: async () => {
        const tab = activeTab();
        if (!tab) return;
        useLayout.getState().show('ai');
        const { useAiChat } = await import('./aiEntry');
        useAiChat.getState().newChat(tab.id);
      },
    },
  );
}

export function AiHost() {
  useEffect(registerAiCommands, []);
  return null;
}
