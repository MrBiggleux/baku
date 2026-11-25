// Developer toolbox (DevToys-like): one window, the tools listed on the left (filtered as you
// type), the tool on the right. Every tool visited stays mounted while the window is open, so
// switching back keeps what was typed; nothing is written to disk.
import {
  ArrowLeftRight,
  Binary,
  Braces,
  CaseSensitive,
  Clock,
  Code2,
  Fingerprint,
  Hash,
  KeyRound,
  Palette,
  Regex,
  Search,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import { fold } from '../../lib/listbox';
import { stopRegexWorker } from '../../lib/devtools/regexClient';
import { DEV_TOOLS, useDevTools, type DevToolId } from '../../store/devTools';
import { Modal } from '../Modal';
import { BasesTool, CaseTool } from './ConvertTools';
import { ColorTool } from './ColorTool';
import { CompareTool } from './CompareTool';
import { EncodeTool } from './EncodeTool';
import { GuidTool } from './GuidTool';
import { HashTool } from './HashTool';
import { JsonTool } from './JsonTool';
import { JwtTool } from './JwtTool';
import { RegexTool } from './RegexTool';
import { TimeTool } from './TimeTool';
import { XmlTool } from './XmlTool';
import '../../styles/devtools.css';

const TOOL_ICONS: Record<DevToolId, LucideIcon> = {
  json: Braces,
  xml: Code2,
  compare: ArrowLeftRight,
  hash: Hash,
  guid: Fingerprint,
  color: Palette,
  encode: Binary,
  jwt: KeyRound,
  time: Clock,
  regex: Regex,
  case: CaseSensitive,
  bases: Binary,
};

const GROUPS: { id: 'formats' | 'generate' | 'encode' | 'convert'; tools: DevToolId[] }[] = [
  { id: 'formats', tools: ['json', 'xml', 'compare'] },
  { id: 'generate', tools: ['guid', 'hash', 'color'] },
  { id: 'encode', tools: ['encode', 'jwt', 'regex'] },
  { id: 'convert', tools: ['time', 'bases', 'case'] },
];

const TOOLS: Record<DevToolId, () => React.JSX.Element> = {
  json: JsonTool,
  xml: XmlTool,
  compare: CompareTool,
  hash: HashTool,
  guid: GuidTool,
  color: ColorTool,
  encode: EncodeTool,
  jwt: JwtTool,
  time: TimeTool,
  regex: RegexTool,
  case: CaseTool,
  bases: BasesTool,
};

export default function DevToolsWindow() {
  const t = useT();
  const open = useDevTools((s) => s.open);
  const tool = useDevTools((s) => s.tool);
  const [query, setQuery] = useState('');
  // Tools opened since the window was: they stay mounted (hidden), keeping their state.
  const [visited, setVisited] = useState<DevToolId[]>([tool]);
  if (!visited.includes(tool)) setVisited([...visited, tool]);

  useEffect(() => {
    if (!open) stopRegexWorker();
  }, [open]);

  const matches = useMemo(() => {
    const q = fold(query.trim());
    return DEV_TOOLS.filter(
      (id) =>
        !q ||
        fold(`${t(`devtools.tools.${id}.name`)} ${t(`devtools.tools.${id}.keywords`)}`).includes(q),
    );
  }, [query, t]);

  const select = (id: DevToolId) => useDevTools.getState().select(id);
  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || !matches.length) return;
    e.preventDefault();
    const at = matches.indexOf(tool);
    const next = matches[(at + step + matches.length) % matches.length];
    select(next);
    e.currentTarget.querySelector<HTMLElement>(`[data-tool="${next}"]`)?.focus();
  };

  return (
    <Modal
      open={open}
      onClose={() => useDevTools.getState().close()}
      title={t('devtools.title')}
      icon={<Wrench size={18} />}
      width={1040}
      resizable="devtools"
      className="devtools"
    >
      <div className="dt-main">
        <nav className="dt-nav" aria-label={t('devtools.title')}>
          <div className="dt-search">
            <Search size={14} aria-hidden />
            <input
              className="input"
              value={query}
              placeholder={t('devtools.search')}
              aria-label={t('devtools.search')}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && matches[0]) select(matches[0]);
              }}
            />
          </div>
          <div className="dt-list" role="tablist" aria-orientation="vertical" onKeyDown={onListKey}>
            {GROUPS.map((group) => {
              const shown = group.tools.filter((id) => matches.includes(id));
              if (!shown.length) return null;
              return (
                <div key={group.id} className="dt-group" role="presentation">
                  <div className="dt-group-title" role="presentation">
                    {t(`devtools.groups.${group.id}`)}
                  </div>
                  {shown.map((id) => {
                    const Icon = TOOL_ICONS[id];
                    return (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        id={`dt-tab-${id}`}
                        data-tool={id}
                        aria-selected={id === tool}
                        aria-controls={`dt-panel-${id}`}
                        tabIndex={id === tool ? 0 : -1}
                        className={`dt-tab${id === tool ? ' selected' : ''}`}
                        onClick={() => select(id)}
                      >
                        <Icon size={15} aria-hidden />
                        <span>{t(`devtools.tools.${id}.name`)}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
            {!matches.length && <p className="faint dt-none">{t('devtools.noTool')}</p>}
          </div>
        </nav>
        {visited.map((id) => {
          const Tool = TOOLS[id];
          return (
            <section
              key={id}
              className="dt-panel"
              role="tabpanel"
              id={`dt-panel-${id}`}
              aria-labelledby={`dt-tab-${id}`}
              hidden={id !== tool}
            >
              <header className="dt-head">
                <h3>{t(`devtools.tools.${id}.name`)}</h3>
                <p className="faint">{t(`devtools.tools.${id}.description`)}</p>
              </header>
              <Tool />
            </section>
          );
        })}
      </div>
    </Modal>
  );
}
