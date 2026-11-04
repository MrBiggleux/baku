// Composer of the AI chat (issue #58): the context chips, always visible and removable before
// sending (the active editor's file, selection and diagnostics; open editors, symbols, files
// added with `@` or the + menu; documents of the plugins, issue #64: Confluence pages, Jira
// issues, with their size), the message, the quick actions (and the spec coverage review),
// Send / Stop.
import {
  AtSign,
  BookOpen,
  ClipboardCheck,
  CircleX,
  FileText,
  Files,
  ListTree,
  Plus,
  SendHorizontal,
  Square,
  TextSelect,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useLocale, useT } from '../../i18n';
import type { ChatAction } from '../../lib/ai/chat';
import {
  autoChips,
  chipId,
  composeChips,
  type ChipKind,
  type ContextChip,
} from '../../lib/ai/context';
import { backend } from '../../lib/backend';
import { openMenuBelow } from '../../lib/contextMenu';
import { displayPath, workspaceRoots } from '../../lib/locations';
import { loadedEditorPort } from '../../lib/ai/editorPort';
import { aiExcludedIn, useAiSettings } from '../../store/aiSettings';
import { runAction, useAiChat, useAiDialogs } from '../../store/aiChat';
import { useBuild } from '../../store/build';
import { useCursorStatus, useEditors } from '../../store/editors';
import { useWorkspace } from '../../store/workspace';
import { chipText } from './chipText';
import { useAiContextSources } from './contextSources';
import { PluginIcon } from '../../plugins/ui/icons';

const CHIP_ICONS: Record<ChipKind, ReactNode> = {
  file: <FileText size={12} />,
  selection: <TextSelect size={12} />,
  editors: <Files size={12} />,
  diagnostics: <CircleX size={12} />,
  symbols: <ListTree size={12} />,
  document: <BookOpen size={12} />,
};

const ACTIONS: ChatAction[] = ['explain', 'fix', 'tests', 'commit'];

/** The chips of the composer, following the active editor. */
function useChips(tabId: string): ContextChip[] {
  const auto = useAiSettings((s) => s.autoContext);
  // The exclusions (issue #72): a newly excluded file loses its chip.
  const exclusions = useAiSettings((s) => s.exclusions);
  const active = useEditors((s) => s.tabs[tabId]?.active ?? null);
  // React tip: selectors returning primitives: moving the cursor without a selection changes
  // nothing here, so the composer does not re-render.
  const selectedLine = useCursorStatus((s) => {
    const c = s.status;
    return c && c.tabId === tabId && c.path === active && c.selected > 0 ? c.line : 0;
  });
  const buildCount = useBuild(
    (s) => (s.tabs[tabId]?.diagnostics ?? []).filter((d) => d.file === active).length,
  );
  const cursorLine = useCursorStatus((s) => (s.status?.tabId === tabId ? s.status.line : 0));
  const manual = useAiChat((s) => s.tabs[tabId]?.manual);
  const dismissed = useAiChat((s) => s.tabs[tabId]?.dismissed);
  return useMemo(() => {
    const markers = active ? (loadedEditorPort()?.markers(tabId, active).length ?? 0) : 0;
    const focus =
      auto && active
        ? {
            path: active,
            selection: selectedLine ? ([selectedLine, selectedLine] as [number, number]) : null,
            diagnostics: buildCount + markers,
          }
        : null;
    return composeChips(autoChips(focus), manual ?? [], dismissed ?? [], aiExcludedIn(tabId));
    // `cursorLine`: markers are read again as the user moves (a fixed error goes away).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, auto, active, selectedLine, buildCount, manual, dismissed, cursorLine, exclusions]);
}

/** `@query` being typed before the caret, if any. */
function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const match = /(^|\s)@([^\s@]*)$/.exec(text.slice(0, caret));
  return match ? { start: match.index + match[1].length, query: match[2] } : null;
}

/** Size of a document as a short number (`12k`), in the UI language. */
const shortSize = (count: number, locale: string) =>
  new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(count);

export function Composer({ tabId }: { tabId: string }) {
  const t = useT();
  const locale = useLocale();
  const sources = useAiContextSources();
  const chips = useChips(tabId);
  const busy = useAiChat((s) => !!s.tabs[tabId]?.busy);
  const active = useEditors((s) => s.tabs[tabId]?.active ?? null);
  const [text, setText] = useState('');
  const [caret, setCaret] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const mention = mentionAt(text, caret);
  const [files, setFiles] = useState<string[]>([]);
  const [activeFile, setActiveFile] = useState(0);
  const [mentionClosed, setMentionClosed] = useState(false);
  const picking = !!mention && !mentionClosed;
  // `@`: the files found, then a search in each document provider of the plugins.
  const options = picking
    ? [
        ...files.map((file) => ({ file, source: null })),
        ...sources.map((source) => ({ file: null, source })),
      ]
    : [];

  // Files for the `@` being typed (delayed: not one search per key).
  useEffect(() => {
    if (!picking) return;
    const workspace = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace;
    if (!workspace) return;
    let live = true;
    const timer = setTimeout(async () => {
      const roots = workspaceRoots(workspace);
      const found = await backend
        .findFiles(
          roots.map((r) => r.root),
          mention.query,
          8,
        )
        .catch(() => ({ matches: [] as { root: string; path: string }[] }));
      if (!live) return;
      setFiles(
        found.matches
          .map((m) => (roots.find((r) => r.root === m.root)?.prefix ?? '') + m.path)
          .filter((path) => !aiExcludedIn(tabId)(path)),
      );
      setActiveFile(0);
    }, 120);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [picking, mention?.query, tabId]);

  const chat = useAiChat.getState();
  const send = (action?: ChatAction) => {
    const message = text.trim();
    if (busy || (!message && !action)) return;
    setText('');
    void (action ? runAction(tabId, action, message) : chat.send(tabId, message, chips));
  };
  const openPicker = (source: (typeof sources)[number], query = '') =>
    useAiDialogs.setState({ picker: { tabId, source, query } });
  const pick = (option: (typeof options)[number]) => {
    if (!mention) return;
    if (option.file)
      chat.addChip(tabId, {
        id: chipId('file', option.file),
        kind: 'file',
        path: option.file,
        manual: true,
      });
    else if (option.source) openPicker(option.source, mention.query);
    const next = text.slice(0, mention.start) + text.slice(caret);
    setText(next);
    setCaret(mention.start);
    requestAnimationFrame(() => area.current?.setSelectionRange(mention.start, mention.start));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (picking && options.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setActiveFile((i) => (i + step + options.length) % options.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pick(options[Math.min(activeFile, options.length - 1)]);
        return;
      }
    }
    if (picking && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setMentionClosed(true);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };
  const addMenu = (button: HTMLElement, keyboard: boolean) =>
    openMenuBelow(
      button,
      [
        {
          label: t('ai.context.addFile'),
          icon: <AtSign size={14} />,
          onClick: () => {
            const next = `${text}${text && !/\s$/.test(text) ? ' ' : ''}@`;
            setText(next);
            setCaret(next.length);
            setMentionClosed(false);
            requestAnimationFrame(() => {
              area.current?.focus();
              area.current?.setSelectionRange(next.length, next.length);
            });
          },
        },
        {
          label: t('ai.context.addEditors'),
          icon: <Files size={14} />,
          onClick: () =>
            chat.addChip(tabId, { id: chipId('editors'), kind: 'editors', manual: true }),
        },
        {
          label: t('ai.context.addSymbols'),
          icon: <ListTree size={14} />,
          disabled: !active,
          onClick: () =>
            active &&
            chat.addChip(tabId, {
              id: chipId('symbols', active),
              kind: 'symbols',
              path: active,
              manual: true,
            }),
        },
        {
          label: t('ai.context.addDiagnostics'),
          icon: <CircleX size={14} />,
          onClick: () =>
            chat.addChip(tabId, { id: chipId('diagnostics'), kind: 'diagnostics', manual: true }),
        },
        // Documents of the plugins (Confluence pages, Jira issues): a search, then the pick.
        ...(sources.length ? ['-' as const] : []),
        ...sources.map((source) => ({
          label: t('ai.context.addFrom', { source: source.title }),
          tip: source.plugin,
          icon: <PluginIcon name={source.icon} size={14} />,
          onClick: () => openPicker(source),
        })),
      ],
      keyboard,
    );

  return (
    <div className="ai-composer">
      <div className="ai-chips" role="list" aria-label={t('ai.context.title')}>
        {chips.map((chip) => (
          <span
            key={chip.id}
            role="listitem"
            className={`ai-chip${chip.manual ? ' manual' : ''}`}
            data-tip={
              chip.doc
                ? (chip.doc.url ?? chip.doc.title)
                : chip.path
                  ? displayPath(chip.path)
                  : t(`ai.context.kinds.${chip.kind}`)
            }
          >
            {CHIP_ICONS[chip.kind]}
            <span className="ellipsis">{chipText(chip, t)}</span>
            {chip.doc && (
              <span
                className="ai-chip-size"
                data-tip={t('ai.context.size', { count: chip.doc.size })}
                aria-label={t('ai.context.size', { count: chip.doc.size })}
              >
                {shortSize(chip.doc.size, locale)}
              </span>
            )}
            <button
              type="button"
              className="ai-chip-remove"
              aria-label={t('ai.context.remove', { chip: chipText(chip, t) })}
              onClick={() => chat.removeChip(tabId, chip.id)}
            >
              <X size={11} />
            </button>
          </span>
        ))}
        <button
          type="button"
          className="ai-chip add"
          aria-label={t('ai.context.add')}
          data-tip={t('ai.context.add')}
          onClick={(e) => addMenu(e.currentTarget, e.detail === 0)}
        >
          <Plus size={12} />
          {!chips.length && <span>{t('ai.context.none')}</span>}
        </button>
      </div>
      <div className="ai-input">
        {picking && options.length > 0 && (
          <ul
            className="ai-mentions"
            role="listbox"
            id={`ai-mentions-${tabId}`}
            aria-label={t('ai.context.addFile')}
          >
            {options.map((option, i) => (
              <li
                key={option.file ?? `${option.source?.pluginId}/${option.source?.provider}`}
                id={`ai-mention-${i}`}
                role="option"
                aria-selected={i === activeFile}
                className={i === activeFile ? 'active' : ''}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(option);
                }}
              >
                {option.file ? (
                  <>
                    <FileText size={12} aria-hidden />{' '}
                    <span className="ellipsis">{displayPath(option.file)}</span>
                  </>
                ) : (
                  <>
                    <PluginIcon name={option.source?.icon} size={12} />{' '}
                    <span className="ellipsis">
                      {mention?.query
                        ? t('ai.context.searchIn', {
                            source: option.source?.title ?? '',
                            query: mention.query,
                          })
                        : t('ai.context.addFrom', { source: option.source?.title ?? '' })}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={area}
          className="textarea ai-textarea"
          rows={3}
          value={text}
          placeholder={t('ai.panel.placeholder')}
          aria-label={t('ai.panel.message')}
          aria-autocomplete="list"
          aria-controls={picking && options.length ? `ai-mentions-${tabId}` : undefined}
          aria-activedescendant={picking && options.length ? `ai-mention-${activeFile}` : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart);
            setMentionClosed(false);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className="ai-composer-bar">
        <div className="ai-actions" role="group" aria-label={t('ai.actions.title')}>
          {ACTIONS.map((action) => (
            <button
              key={action}
              type="button"
              className="btn small ghost"
              disabled={busy}
              data-tip={t(`ai.actions.${action}.tip`)}
              onClick={() => send(action)}
            >
              {t(`ai.actions.${action}.short`)}
            </button>
          ))}
          <button
            type="button"
            className="btn small ghost"
            disabled={busy}
            data-tip={t('ai.review.tip')}
            onClick={() => useAiDialogs.setState({ setup: { tabId } })}
          >
            <ClipboardCheck size={12} /> {t('ai.review.short')}
          </button>
        </div>
        <span className="grow" />
        {busy ? (
          <button type="button" className="btn small" onClick={() => chat.stop(tabId)}>
            <Square size={12} /> {t('ai.panel.stop')}
          </button>
        ) : (
          <button
            type="button"
            className="btn small primary"
            disabled={!text.trim()}
            onClick={() => send()}
          >
            <SendHorizontal size={13} /> {t('ai.panel.send')}
          </button>
        )}
      </div>
    </div>
  );
}
