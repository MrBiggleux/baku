// "Licences and components" (Settings › About): the components of docs/licenses.md, each with its
// use, licence and notes, and the libraries of the build (npm packages bundled in the UI, Rust
// crates linked in the application, `npm run licenses`), searchable and filtered by licence.
// Loaded with `React.lazy` when it is first opened: the 800 rows stay off the start-up path.
import { useVirtualizer } from '@tanstack/react-virtual';
import { ExternalLink, Scale, Search } from 'lucide-react';
import { memo, useMemo, useRef, useState } from 'react';
import doc from '../../../docs/licenses.md?raw';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  filterLibraries,
  licenseCounts,
  parseLicensesDoc,
  type ComponentSection,
  type Library,
} from '../../lib/licenses';
import inventory from '../../lib/thirdParty.generated.json';
import { Modal } from '../Modal';
import { Segmented } from '../ui';
import '../../styles/licenses.css';

type View = 'components' | 'npm' | 'cargo';
const ROW = 34;

// Parsed once, when the module loads (it loads with the dialog).
const SECTIONS: ComponentSection[] = parseLicensesDoc(doc);

/** The sections of docs/licenses.md shown in the UI's language (others keep their title). */
const SECTION_KEYS: [
  RegExp,
  'bundled' | 'kit' | 'mermaid' | 'grammars' | 'downloaded' | 'machine',
][] = [
  [/^Bundled/i, 'bundled'],
  [/^Bestiaire kit/i, 'kit'],
  [/^Mermaid/i, 'mermaid'],
  [/^TextMate/i, 'grammars'],
  [/^Downloaded/i, 'downloaded'],
  [/^Used if installed/i, 'machine'],
];
/** Licence chips shown before "more". */
const CHIPS = 10;
const LIBRARIES: Record<'npm' | 'cargo', Library[]> = inventory;

export default function LicensesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const [view, setView] = useState<View>('components');
  const [query, setQuery] = useState('');
  const [family, setFamily] = useState<string | null>(null);
  const componentCount = SECTIONS.reduce((n, s) => n + s.rows.length, 0);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('settings.licenses.title')}
      icon={<Scale size={18} />}
      width={900}
      resizable="licenses"
      className="licenses-dialog"
    >
      <p className="faint licenses-intro">{t('settings.licenses.intro')}</p>
      <div className="licenses-toolbar">
        <Segmented<View>
          value={view}
          aria-label={t('settings.licenses.view')}
          onChange={(v) => {
            setView(v);
            setFamily(null);
          }}
          options={[
            {
              value: 'components',
              label: t('settings.licenses.components', { count: String(componentCount) }),
            },
            {
              value: 'npm',
              label: t('settings.licenses.npm', { count: String(LIBRARIES.npm.length) }),
            },
            {
              value: 'cargo',
              label: t('settings.licenses.cargo', { count: String(LIBRARIES.cargo.length) }),
            },
          ]}
        />
        <label className="licenses-search">
          <Search size={14} aria-hidden />
          <input
            className="input"
            type="search"
            data-autofocus
            value={query}
            placeholder={t('settings.licenses.search')}
            aria-label={t('settings.licenses.search')}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      {view === 'components' ? (
        <Components query={query} />
      ) : (
        <Libraries libraries={LIBRARIES[view]} query={query} family={family} onFamily={setFamily} />
      )}
    </Modal>
  );
}

/** The sections of docs/licenses.md, rows matching the query. */
function Components({ query }: { query: string }) {
  const t = useT();
  const q = query.trim().toLowerCase();
  const sections = useMemo(
    () =>
      SECTIONS.map((s) => ({
        ...s,
        rows: q
          ? s.rows.filter((r) =>
              `${r.name} ${r.use} ${r.license} ${r.notes}`.toLowerCase().includes(q),
            )
          : s.rows,
      })).filter((s) => s.rows.length),
    [q],
  );
  if (!sections.length)
    return <p className="faint licenses-empty">{t('settings.licenses.none')}</p>;
  return (
    <div className="licenses-components">
      {sections.map((section) => (
        <section key={section.title} aria-label={section.title}>
          <h3>
            {(() => {
              const key = SECTION_KEYS.find(([test]) => test.test(section.title))?.[1];
              return key ? t(`settings.licenses.sections.${key}`) : section.title;
            })()}
          </h3>
          <ul>
            {section.rows.map((row, i) => (
              <li key={`${row.name}-${i}`}>
                <details>
                  <summary>
                    <span className="licenses-name">{row.name}</span>
                    {row.license && <span className="licenses-badge">{row.license}</span>}
                    {row.status && <span aria-hidden>{row.status}</span>}
                  </summary>
                  {row.use && (
                    <p>
                      <strong>{t('settings.licenses.use')}</strong> {row.use}
                    </p>
                  )}
                  {row.notes && <p className="faint">{row.notes}</p>}
                </details>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** A library list: licence chips (counts) and a virtualised list. */
function Libraries({
  libraries,
  query,
  family,
  onFamily,
}: {
  libraries: Library[];
  query: string;
  family: string | null;
  onFamily: (family: string | null) => void;
}) {
  const t = useT();
  const counts = useMemo(() => licenseCounts(libraries), [libraries]);
  const [allChips, setAllChips] = useState(false);
  const rows = useMemo(() => filterLibraries(libraries, query, family), [libraries, query, family]);
  const scroller = useRef<HTMLDivElement>(null);
  // React tip: the virtualiser renders only the rows in view (590 crates, a few dozen nodes).
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW,
    overscan: 10,
  });
  return (
    <>
      <div className="licenses-chips" role="group" aria-label={t('settings.licenses.byLicense')}>
        {(allChips ? counts : counts.slice(0, CHIPS)).map(([name, count]) => (
          <button
            key={name}
            type="button"
            className={`licenses-chip${family === name ? ' active' : ''}`}
            aria-pressed={family === name}
            onClick={() => onFamily(family === name ? null : name)}
          >
            {name} <span className="faint">{count}</span>
          </button>
        ))}
        {counts.length > CHIPS && (
          <button
            type="button"
            className="licenses-chip more"
            onClick={() => setAllChips((v) => !v)}
          >
            {allChips
              ? t('settings.licenses.fewer')
              : t('settings.licenses.more', { count: String(counts.length - CHIPS) })}
          </button>
        )}
      </div>
      <div
        ref={scroller}
        className="licenses-list"
        role="list"
        aria-label={t('settings.licenses.list')}
      >
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => (
            <LibraryRow key={item.key} library={rows[item.index]} top={item.start} />
          ))}
        </div>
        {!rows.length && <p className="faint licenses-empty">{t('settings.licenses.none')}</p>}
      </div>
    </>
  );
}

const LibraryRow = memo(function LibraryRow({ library, top }: { library: Library; top: number }) {
  const t = useT();
  return (
    <div
      role="listitem"
      className="licenses-row"
      style={{ transform: `translateY(${top}px)`, height: ROW }}
    >
      <span className="licenses-name ellipsis">{library.name}</span>
      <span className="faint mono">{library.version}</span>
      <span className="licenses-badge">{library.license}</span>
      {library.url ? (
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('settings.licenses.openLink', { name: library.name })}
          data-tip={library.url}
          onClick={() => void backend.openUrl(library.url!)}
        >
          <ExternalLink size={13} />
        </button>
      ) : (
        <span />
      )}
    </div>
  );
});
