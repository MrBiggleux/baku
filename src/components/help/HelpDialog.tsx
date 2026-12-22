// From Gitsune ae9906a `src/components/help/HelpDialog.tsx`; differences: English comments, Baku
// topics and icons, Baku's `Modal` (`data-autofocus`), texts of the dialog in the `help` locale
// zone, shortcut table built with `<Keys>` (names in `help.shortcutNames`), labelled table of
// contents, pager with tooltips.
import {
  Bell,
  StickyNote,
  Wrench,
  Import,
  Binary,
  Cable,
  Cpu,
  Shapes,
  Bug,
  FlaskConical,
  ChartPie,
  Database,
  AppWindow,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Command,
  FileCode2,
  Pilcrow,
  FileText,
  FolderTree,
  GitBranch,
  Copy,
  Crosshair,
  Hammer,
  Keyboard,
  Languages,
  Lightbulb,
  ListTodo,
  ListTree,
  FileCog,
  Package,
  PackageSearch,
  Palette,
  Paintbrush,
  Cog,
  PanelsTopLeft,
  Plug,
  Puzzle,
  Bot,
  Rocket,
  ScanSearch,
  Network,
  ScrollText,
  Search,
  Columns2,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
  TableProperties,
  type LucideIcon,
  Radio,
  Boxes,
  Braces,
  History,
  Eye,
  PackageCheck,
  Activity,
  Workflow,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import {
  fill,
  HELP_GROUPS,
  HELP_TOPICS,
  helpContent,
  searchTopics,
  TOPIC_GROUP,
  type HelpBlock,
  type HelpTopicId,
} from '../../help';
import { useT } from '../../i18n';
import { APP_VERSION } from '../../lib/releaseNotes';
import { SHORTCUTS, type ShortcutId } from '../../lib/shortcuts';
import { useHelp } from '../../store/help';
import { useSettings } from '../../store/settings';
import { Modal } from '../Modal';
import { Keys } from '../ui';
import '../../styles/help.css';
import { useShortcutNames } from './helpText';
import { Inline } from './Inline';
import { ReleaseNotes } from './ReleaseNotes';

const ICONS: Record<HelpTopicId, LucideIcon> = {
  start: Rocket,
  migrate: Import,
  tabs: AppWindow,
  trust: ShieldCheck,
  explorer: FolderTree,
  projects: Package,
  resources: Languages,
  nuget: PackageSearch,
  retarget: Crosshair,
  editor: FileCode2,
  groups: Columns2,
  whitespace: Pilcrow,
  intelligence: Sparkles,
  decompiled: Binary,
  outline: ListTree,
  languages: FileCog,
  styles: Paintbrush,
  native: Cog,
  t4: FileCode2,
  profiler: Activity,
  diagrams: Network,
  patterns: Shapes,
  markdown: FileText,
  search: Search,
  panels: PanelsTopLeft,
  notifications: Bell,
  terminal: SquareTerminal,
  tasks: ListTodo,
  logs: TableProperties,
  logSources: Radio,
  build: Hammer,
  netfx: ScanSearch,
  wf3: Workflow,
  debug: Bug,
  tests: FlaskConical,
  coverage: ChartPie,
  ef: Database,
  boards: Cpu,
  serial: Cable,
  aspire: Boxes,
  scratch: Braces,
  notes: StickyNote,
  stack: Bug,
  devtools: Wrench,
  npm: Package,
  legacy: History,
  preview: Eye,
  prerequisites: PackageCheck,
  integrations: Plug,
  git: GitBranch,
  plugins: Puzzle,
  ai: Bot,
  analysis: ShieldCheck,
  commands: Command,
  appearance: Palette,
  shortcuts: Keyboard,
  releases: ScrollText,
};

/** Formatting of a help text: shortcuts of the system, code, bold and links. */
type Text = (value: string) => JSX.Element;

/**
 * Built-in help: table of contents with a search, one page per topic. After an update, it opens
 * on its own on the release notes ("what's new"): the footer then offers "Close" (they come back
 * at the next update) and "Close and don't show again".
 */
export function HelpDialog() {
  const t = useT();
  const open = useHelp((s) => s.open);
  const whatsNew = useHelp((s) => s.whatsNew);
  const close = useHelp((s) => s.close);
  const setTopic = useHelp((s) => s.setTopic);
  const shortcut = useShortcutNames();
  // Escape, ✕, click on the backdrop: "Close" (never "don't show again"). React tip: the function
  // is stable (`useCallback`), and it is not `close` itself, which would receive the click event
  // as its argument.
  const onClose = useCallback(() => close(false), [close]);
  const text: Text = (value) => <Inline text={fill(value, shortcut)} onLink={setTopic} />;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={whatsNew ? t('help.whatsNew.title', { version: APP_VERSION }) : t('help.title')}
      icon={whatsNew ? <Sparkles size={18} /> : <BookOpen size={18} />}
      width={1000}
      className="help-dialog"
      resizable="help"
      footer={
        whatsNew ? (
          <>
            <span className="help-footer-hint">{text(t('help.whatsNew.hint'))}</span>
            <button
              type="button"
              className="btn ghost"
              data-tip={t('help.whatsNew.closeForeverTitle')}
              onClick={() => close(true)}
            >
              {t('help.whatsNew.closeForever')}
            </button>
            <button
              type="button"
              className="btn primary"
              data-autofocus
              data-tip={t('help.whatsNew.closeTitle')}
              onClick={onClose}
            >
              {t('help.whatsNew.close')}
            </button>
          </>
        ) : (
          <button type="button" className="btn" onClick={onClose}>
            {t('ui.close')}
          </button>
        )
      }
    >
      <HelpBody text={text} autoFocusSearch={!whatsNew} />
    </Modal>
  );
}

/**
 * Table of contents and page. React tip: rendered as the content of the window, it is unmounted
 * when the window closes; the search therefore starts from scratch at each opening (the topic is
 * kept in the store).
 */
function HelpBody({ text, autoFocusSearch }: { text: Text; autoFocusSearch: boolean }) {
  const t = useT();
  const shortcut = useShortcutNames();
  const topic = useHelp((s) => s.topic);
  const setTopic = useHelp((s) => s.setTopic);
  const language = useSettings((s) => s.language);
  const content = helpContent(language);
  const [query, setQuery] = useState('');
  // React tip: `useMemo` runs the search only when the query or the language changes.
  const results = useMemo(() => searchTopics(content, query, language), [content, query, language]);
  const body = useRef<HTMLElement>(null);
  const page = content.topics[topic];
  const index = HELP_TOPICS.indexOf(topic);
  const previous = HELP_TOPICS[index - 1];
  const next = HELP_TOPICS[index + 1];

  // New topic: back to the top of the page. React tip: braces required, an effect may only
  // return a cleanup function.
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [topic]);

  return (
    <div className="help-layout">
      <nav className="help-nav" aria-label={t('help.contents')}>
        <label className="help-search">
          <Search size={14} aria-hidden />
          <input
            data-autofocus={autoFocusSearch || undefined}
            value={query}
            placeholder={t('help.search')}
            aria-label={t('help.search')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && results[0] && setTopic(results[0])}
          />
        </label>
        {results.length === 0 && (
          <p className="help-empty" role="status">
            {t('help.noResults')}
          </p>
        )}
        {HELP_GROUPS.map((group) => {
          const ids = results.filter((id) => TOPIC_GROUP[id] === group);
          if (!ids.length) return null;
          return (
            <section key={group} className="help-nav-group">
              <h3>{t(`help.groups.${group}`)}</h3>
              {ids.map((id) => {
                const Icon = ICONS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    className={`help-topic${id === topic ? ' active' : ''}`}
                    aria-current={id === topic ? 'page' : undefined}
                    onClick={() => setTopic(id)}
                    data-tip={fill(content.topics[id].summary, shortcut)}
                  >
                    <Icon size={14} aria-hidden />
                    <span>{content.topics[id].title}</span>
                  </button>
                );
              })}
            </section>
          );
        })}
      </nav>

      <article className="help-body" ref={body} aria-labelledby="help-page-title">
        {/* React tip: key = topic, the page is recreated (and its fade replayed) at each change. */}
        <div className="help-page" key={topic}>
          <div className="help-eyebrow">{t(`help.groups.${TOPIC_GROUP[topic]}`)}</div>
          <h2 id="help-page-title">{page.title}</h2>
          <p className="lead">{text(page.summary)}</p>
          {page.blocks.map((block, i) => (
            <Block key={i} block={block} text={text} />
          ))}
          <footer className="help-pager">
            {previous && (
              <button
                type="button"
                className="btn ghost"
                data-tip={t('help.previous')}
                onClick={() => setTopic(previous)}
              >
                <ArrowLeft size={14} aria-hidden />
                {content.topics[previous].title}
              </button>
            )}
            <span className="spacer" />
            {next && (
              <button
                type="button"
                className="btn ghost"
                data-tip={t('help.next')}
                onClick={() => setTopic(next)}
              >
                {content.topics[next].title}
                <ArrowRight size={14} aria-hidden />
              </button>
            )}
          </footer>
        </div>
      </article>
    </div>
  );
}

function Block({ block, text }: { block: HelpBlock; text: Text }) {
  switch (block.type) {
    case 'p':
      return <p>{text(block.text)}</p>;
    case 'h':
      return <h3>{text(block.text)}</h3>;
    case 'list':
      return (
        <ul>
          {block.items.map((item, i) => (
            <li key={i}>{text(item)}</li>
          ))}
        </ul>
      );
    case 'steps':
      return (
        <ol className="help-steps">
          {block.items.map((item, i) => (
            <li key={i}>{text(item)}</li>
          ))}
        </ol>
      );
    case 'tip':
      return (
        <aside className="help-tip">
          <Lightbulb size={15} aria-hidden />
          <div>{text(block.text)}</div>
        </aside>
      );
    case 'code':
      return <CodeBlock code={block.code} title={block.title} />;
    case 'table':
      return (
        <table className="help-table">
          <thead>
            <tr>
              {block.head.map((h) => (
                <th key={h}>{text(h)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{text(cell)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'shortcuts':
      return <ShortcutTable text={text} />;
    case 'releases':
      return <ReleaseNotes />;
  }
}

/** Snippet to copy, with a "Copied" feedback. */
function CodeBlock({ code, title }: { code: string; title?: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <figure className="help-code">
      <figcaption>
        <span>{title}</span>
        <button
          type="button"
          className={`help-copy${copied ? ' done' : ''}`}
          onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopied(true))}
        >
          {copied ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
          {copied ? t('help.copied') : t('help.copy')}
        </button>
      </figcaption>
      <pre>
        <code>{code}</code>
      </pre>
    </figure>
  );
}

/** Shortcuts of `lib/shortcuts.ts` (keys of the system), then the gestures of the help. */
function ShortcutTable({ text }: { text: Text }) {
  const t = useT();
  const language = useSettings((s) => s.language);
  const { gestures } = helpContent(language);
  return (
    <table className="help-table">
      <thead>
        <tr>
          <th>{t('help.shortcutsHead.action')}</th>
          <th>{t('help.shortcutsHead.keys')}</th>
        </tr>
      </thead>
      <tbody>
        {(Object.keys(SHORTCUTS) as ShortcutId[]).map((id) => (
          <tr key={id}>
            <td>{t(`help.shortcutNames.${id}`)}</td>
            <td>
              <Keys id={id} />
            </td>
          </tr>
        ))}
        {gestures.map(([action, gesture]) => (
          <tr key={action}>
            <td>{action}</td>
            <td>{text(gesture)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
