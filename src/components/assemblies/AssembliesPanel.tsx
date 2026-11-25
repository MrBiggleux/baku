// Assembly explorer (ADR 0015, P2-M8): the assemblies opened, their namespaces, types and
// members, decompiled to C# or IL into read-only documents (store/assemblies.ts). A side panel,
// loaded on first display; the tree is virtualised, keyboard-driven like the explorer's.
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Binary,
  Box,
  Braces,
  Bug,
  BugOff,
  ChevronRight,
  CircleX,
  Component,
  Copy,
  FileCode2,
  FolderDown,
  FolderOpen,
  Hammer,
  Hash,
  Library,
  ListOrdered,
  Loader2,
  PackagePlus,
  RefreshCw,
  SquareFunction,
  Trash2,
  Variable,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { useT, type Translate } from '../../i18n';
import {
  assemblyFile,
  buildRows,
  parentIndex,
  shortFramework,
  type AssemblyRow,
} from '../../lib/assemblies';
import { onAssembliesQueued, takeAssemblies } from '../../lib/assemblyQueue';
import { isMenuKey, openMenu, openMenuFrom, type MenuItem } from '../../lib/contextMenu';
import { copyText } from '../../lib/fileActions';
import type { AssemblyMemberKind, AssemblyTypeKind, DecompileLanguage } from '../../lib/types';
import { useAssemblies } from '../../store/assemblies';
import { useWorkspace } from '../../store/workspace';
import { Segmented } from '../ui';
import '../../styles/assemblies.css';

const ROW = 22;

const TYPE_ICONS: Record<AssemblyTypeKind, LucideIcon> = {
  class: Box,
  'static-class': Box,
  record: Box,
  struct: Component,
  'record-struct': Component,
  interface: Component,
  enum: ListOrdered,
  delegate: Zap,
};

const MEMBER_ICONS: Record<AssemblyMemberKind, LucideIcon> = {
  constructor: Hammer,
  method: SquareFunction,
  operator: Wrench,
  property: Wrench,
  event: Zap,
  field: Variable,
  constant: Hash,
};

/** An error of the decompiler, translated (`diagnostics-failed` with the decompiler's code). */
function errorText(t: Translate, error: unknown): string {
  const e = (error ?? {}) as { code?: string; subject?: string; detail?: string };
  const code = e.code === 'diagnostics-failed' ? e.subject : undefined;
  const detail = e.detail ?? e.subject ?? '';
  switch (code) {
    case 'notAnAssembly':
    case 'typeNotFound':
    case 'memberNotFound':
    case 'decompileFailed':
    case 'folderNotEmpty':
      return t(`assemblies.errors.${code}`, { detail });
    default:
      return t('assemblies.errors.other', { detail: e.code ?? String(error) });
  }
}

export default function AssembliesPanel() {
  const t = useT();
  // React tip: narrow selectors; the rows are derived with useMemo from the slices they read.
  const paths = useAssemblies((s) => s.paths);
  const entries = useAssemblies((s) => s.entries);
  const members = useAssemblies((s) => s.members);
  const expandedList = useAssemblies((s) => s.expanded);
  const filter = useAssemblies((s) => s.filter);
  const language = useAssemblies((s) => s.language);
  const selected = useAssemblies((s) => s.selected);
  const hits = useAssemblies((s) => s.hits);
  const searching = useAssemblies((s) => s.searching);
  const hasWorkspace = useWorkspace(
    (s) => !!s.tabs.find((tab) => tab.id === s.activeId)?.workspace?.solution.nodes.length,
  );
  const store = useAssemblies.getState();

  // The list is kept between sessions: its assemblies are read when the panel shows them.
  useEffect(() => {
    useAssemblies.getState().loadAll();
  }, [paths]);
  // Assemblies asked from the palette or the explorer (lib/assemblyQueue.ts).
  useEffect(() => {
    const consume = () => {
      const queued = takeAssemblies();
      if (queued.length) void useAssemblies.getState().add(queued);
    };
    consume();
    return onAssembliesQueued(consume);
  }, []);

  const rows = useMemo(() => {
    const list = paths.map((path) => entries[path] ?? { path, state: 'loading' as const });
    return buildRows(list, new Set(expandedList), members, filter, hits);
  }, [paths, entries, members, expandedList, filter, hits]);
  const selectedIndex = rows.findIndex((r) => r.key === selected);

  const scroller = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW,
    overscan: 12,
  });

  const activate = (row: AssemblyRow, language?: DecompileLanguage) => {
    const s = useAssemblies.getState();
    s.select(row.key);
    if (row.kind === 'type') void s.open(row.path, row.type, undefined, language);
    else if (row.kind === 'member') void s.open(row.path, row.type, row.member, language);
  };
  const toggle = (row: AssemblyRow) => {
    const s = useAssemblies.getState();
    if (row.kind === 'assembly' || row.kind === 'namespace') s.toggle(row.key);
    else if (row.kind === 'type') s.toggle(row.key, { path: row.path, type: row.type });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = selectedIndex < 0 ? 0 : selectedIndex;
    const row = rows[index];
    if (isMenuKey(e)) {
      e.preventDefault();
      const element = scroller.current?.querySelector<HTMLElement>(`[data-index="${index}"]`);
      if (row && element) openMenuFrom(element, rowMenu(t, row), scroller.current!);
      return;
    }
    const go = (i: number) => {
      const target = rows[Math.max(0, Math.min(rows.length - 1, i))];
      if (!target) return;
      store.select(target.key);
      virtualizer.scrollToIndex(rows.indexOf(target));
    };
    const expandable = row && row.kind !== 'member' && row.kind !== 'status';
    const open = row && 'expanded' in row && row.expanded;
    switch (e.key) {
      case 'ArrowDown':
        go(selectedIndex < 0 ? 0 : index + 1);
        break;
      case 'ArrowUp':
        go(index - 1);
        break;
      case 'Home':
        go(0);
        break;
      case 'End':
        go(rows.length - 1);
        break;
      case 'ArrowRight':
        if (expandable && !open) toggle(row);
        else if (open) go(index + 1);
        break;
      case 'ArrowLeft':
        if (expandable && open) toggle(row);
        else if (row) go(parentIndex(rows, index));
        break;
      case 'Enter':
        if (row?.kind === 'type' || row?.kind === 'member') activate(row);
        else if (row) toggle(row);
        break;
      case 'Delete':
        if (row?.kind === 'assembly') store.remove(row.entry.path);
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  return (
    <div className="assemblies">
      <div className="assemblies-toolbar">
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('assemblies.open')}
          data-tip={t('assemblies.open')}
          onClick={() => void store.pick()}
        >
          <FolderOpen size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('assemblies.outputs')}
          data-tip={t('assemblies.outputs')}
          disabled={!hasWorkspace}
          onClick={() => void store.addOutputs()}
        >
          <PackagePlus size={14} />
        </button>
        <input
          className="input assemblies-filter"
          type="search"
          spellCheck={false}
          autoComplete="off"
          placeholder={t('assemblies.filter')}
          aria-label={t('assemblies.filter')}
          value={filter}
          onChange={(e) => store.setFilter(e.target.value)}
        />
        <Segmented<DecompileLanguage>
          value={language}
          aria-label={t('assemblies.language')}
          onChange={(v) => store.setLanguage(v)}
          options={[
            { value: 'csharp', label: t('assemblies.languages.csharp') },
            { value: 'il', label: t('assemblies.languages.il') },
          ]}
        />
      </div>
      {paths.length === 0 ? (
        <div className="assemblies-empty">
          <Binary size={28} aria-hidden className="faint" />
          <p className="strong">{t('assemblies.empty')}</p>
          <p className="faint">{t('assemblies.emptyHint')}</p>
          <button type="button" className="btn small" onClick={() => void store.pick()}>
            <FolderOpen size={14} />
            {t('assemblies.open')}
          </button>
          {hasWorkspace && (
            <button type="button" className="btn small" onClick={() => void store.addOutputs()}>
              <PackagePlus size={14} />
              {t('assemblies.outputs')}
            </button>
          )}
        </div>
      ) : (
        <div
          ref={scroller}
          className="explorer-tree assemblies-tree"
          role="tree"
          aria-label={t('assemblies.tree')}
          tabIndex={0}
          aria-activedescendant={selectedIndex >= 0 ? `asm-row-${selectedIndex}` : undefined}
          onKeyDown={onKeyDown}
        >
          {filter && searching && (
            <p className="faint assemblies-nomatch" role="status">
              <Loader2 size={13} className="spin" aria-hidden /> {t('assemblies.searching')}
            </p>
          )}
          {filter && !searching && !rows.some((r) => r.kind === 'type' || r.kind === 'member') && (
            <p className="faint assemblies-nomatch">{t('assemblies.noMatch')}</p>
          )}
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((item) => {
              const row = rows[item.index];
              return (
                <Row
                  key={row.key}
                  id={`asm-row-${item.index}`}
                  index={item.index}
                  row={row}
                  top={item.start}
                  selected={row.key === selected}
                  onActivate={activate}
                  onToggle={toggle}
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function rowMenu(t: Translate, row: AssemblyRow): MenuItem[] {
  const s = useAssemblies.getState();
  const copy = (text: string) => copyText(text, t('assemblies.copied'));
  switch (row.kind) {
    case 'assembly': {
      const info = row.entry.state === 'loaded' ? row.entry.info : null;
      return [
        info && {
          label: t('assemblies.menu.saveProject'),
          icon: <FolderDown size={14} />,
          onClick: () => void s.saveProject(row.entry.path),
        },
        // Breakpoints in its decompiled code (ADR 0015).
        info && {
          label: t('assemblies.menu.symbols'),
          icon: <Bug size={14} />,
          onClick: () => void s.generateSymbols(row.entry.path),
        },
        info?.symbols && {
          label: t('assemblies.menu.removeSymbols'),
          icon: <BugOff size={14} />,
          onClick: () => void s.removeSymbols(row.entry.path),
        },
        {
          label: t('assemblies.menu.reload'),
          icon: <RefreshCw size={14} />,
          onClick: () => void s.reload(row.entry.path),
        },
        {
          label: t('assemblies.menu.copyPath'),
          icon: <Copy size={14} />,
          onClick: () => copy(row.entry.path),
        },
        info && {
          label: t('assemblies.menu.copyName'),
          icon: <Copy size={14} />,
          onClick: () => copy(info.fullName),
        },
        info &&
          info.references.length > 0 && {
            label: t('assemblies.menu.references', { list: String(info.references.length) }),
            icon: <Library size={14} />,
            children: info.references.map((reference) => ({
              label: reference,
              onClick: () => copy(reference),
            })),
          },
        '-',
        {
          label: t('assemblies.menu.remove'),
          icon: <Trash2 size={14} />,
          danger: true,
          onClick: () => s.remove(row.entry.path),
        },
      ];
    }
    case 'type':
    case 'member': {
      const member = row.kind === 'member' ? row.member : undefined;
      return [
        {
          label: t('assemblies.menu.decompile'),
          icon: <FileCode2 size={14} />,
          onClick: () => void s.open(row.path, row.type, member, 'csharp'),
        },
        {
          label: t('assemblies.menu.il'),
          icon: <Binary size={14} />,
          onClick: () => void s.open(row.path, row.type, member, 'il'),
        },
        '-',
        {
          label: t('assemblies.menu.copyName'),
          icon: <Copy size={14} />,
          onClick: () => copy(member ? `${row.type.fullName}.${member.name}` : row.type.fullName),
        },
      ];
    }
    default:
      return [];
  }
}

interface RowProps {
  id: string;
  index: number;
  row: AssemblyRow;
  top: number;
  selected: boolean;
  onActivate(row: AssemblyRow, language?: DecompileLanguage): void;
  onToggle(row: AssemblyRow): void;
}

/** One row of the tree (React tip: `memo` with stable props: only the changed rows render). */
const Row = memo(function Row({ id, index, row, top, selected, onActivate, onToggle }: RowProps) {
  const t = useT();
  const expandable = row.kind !== 'member' && row.kind !== 'status';
  const expanded = 'expanded' in row && row.expanded;
  let icon: ReactNode = null;
  let label = '';
  let detail: string | undefined;
  let tip: string | undefined;
  let dim = false;
  switch (row.kind) {
    case 'assembly': {
      const { entry } = row;
      icon = <Library size={14} className="asm-icon assembly" />;
      label = entry.state === 'loaded' ? entry.info.name : assemblyFile(entry.path);
      if (entry.state === 'loaded')
        detail = [entry.info.version, shortFramework(entry.info.targetFramework)]
          .filter(Boolean)
          .join(' · ');
      tip = entry.path;
      break;
    }
    case 'namespace':
      icon = <Braces size={14} className="asm-icon namespace" />;
      label = row.name || t('assemblies.globalNamespace');
      break;
    case 'type': {
      const Icon = TYPE_ICONS[row.type.kind];
      icon = <Icon size={14} className={`asm-icon type-${row.type.kind}`} />;
      label = row.type.name;
      detail = row.detail;
      tip = `${t(`assemblies.kinds.${row.type.kind}`)} ${row.type.fullName}`;
      dim = row.type.visibility !== 'public';
      break;
    }
    case 'member': {
      const Icon = MEMBER_ICONS[row.member.kind];
      icon = <Icon size={14} className={`asm-icon member-${row.member.kind}`} />;
      label = row.member.signature;
      detail = row.detail;
      dim = row.member.visibility === 'private' || row.member.visibility === 'internal';
      break;
    }
    case 'status':
      icon =
        row.state === 'loading' ? (
          <Loader2 size={14} className="spin tree-loading" />
        ) : (
          <CircleX size={14} className="asm-icon error" />
        );
      label = row.state === 'loading' ? t('assemblies.loading') : errorText(t, row.error);
      break;
  }
  const onClick = () => {
    useAssemblies.getState().select(row.key);
    if (row.kind === 'assembly' || row.kind === 'namespace') onToggle(row);
    else if (row.kind === 'type' || row.kind === 'member') onActivate(row);
  };
  const onContextMenu = (e: MouseEvent<HTMLDivElement>) => {
    const items = rowMenu(t, row);
    if (!items.length) return;
    useAssemblies.getState().select(row.key);
    openMenu(e, items);
  };
  return (
    <div
      id={id}
      data-index={index}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-expanded={expandable ? expanded : undefined}
      aria-selected={selected}
      aria-label={label}
      aria-description={detail}
      className={`tree-row${selected ? ' selected' : ''}${dim ? ' ignored' : ''}${row.kind === 'status' && row.state === 'failed' ? ' asm-failed' : ''}`}
      style={{ transform: `translateY(${top}px)`, height: ROW, paddingLeft: 6 + row.depth * 14 }}
      title={tip}
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      <span
        className={`tree-twisty${expanded ? ' open' : ''}`}
        aria-hidden
        onClick={
          row.kind === 'type'
            ? (e) => {
                // The twisty of a type shows its members; a click elsewhere decompiles it.
                e.stopPropagation();
                useAssemblies.getState().select(row.key);
                onToggle(row);
              }
            : undefined
        }
      >
        {expandable && <ChevronRight size={13} />}
      </span>
      {icon}
      <span
        className={`tree-label ellipsis${row.kind === 'assembly' ? ' strong' : ''}${row.kind === 'member' ? ' asm-signature' : ''}`}
      >
        {label}
      </span>
      {detail && <span className="tree-detail">{detail}</span>}
      {row.kind === 'assembly' && row.entry.state === 'loaded' && row.entry.info.symbols && (
        <span className="asm-symbols" title={t('assemblies.symbols.badge')}>
          <Bug size={12} aria-label={t('assemblies.symbols.badge')} />
        </span>
      )}
    </div>
  );
});
