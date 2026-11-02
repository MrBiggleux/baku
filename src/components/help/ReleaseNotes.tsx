// From Gitsune ae9906a `src/components/help/ReleaseNotes.tsx`; differences: English comments,
// texts in the `help` locale zone, section headings translated by kind (`sectionKind`), dates
// with `useLocale`, badges of the help (`help-badge`).
import { Sparkles } from 'lucide-react';
import { useLocale, useT } from '../../i18n';
import { APP_VERSION, compareVersions, releasesIn, sectionKind } from '../../lib/releaseNotes';
import { useHelp } from '../../store/help';
import { useOnboarding } from '../../store/onboarding';
import { useSettings } from '../../store/settings';
import { Inline } from './Inline';

/**
 * Release notes of the help: one card per version, the installed one first; those published
 * since the version used before are marked "New". Without any published version: a short text.
 */
export function ReleaseNotes() {
  const t = useT();
  const locale = useLocale();
  const language = useSettings((s) => s.language);
  const previous = useOnboarding((s) => s.previousVersion);
  const setTopic = useHelp((s) => s.setTopic);
  // In the UI language (English when the version is not translated).
  const releases = releasesIn(language);
  // A development version older than the changelog: every note.
  const shown = releases.filter((r) => compareVersions(r.version, APP_VERSION) <= 0);
  const list = shown.length ? shown : releases;
  if (!list.length) return <p className="help-empty-notes">{t('help.releases.empty')}</p>;

  const sectionTitle = (title: string) => {
    const found = sectionKind(title);
    return found ? `${found.emoji} ${t(`help.releases.sections.${found.kind}`)}` : title;
  };
  const date = (value: string | null) =>
    value ? new Date(`${value}T12:00:00`).toLocaleDateString(locale, { dateStyle: 'long' }) : '';
  const untranslated = t('help.releases.untranslated');

  return (
    <div className="release-notes">
      {list.map((release, i) => {
        const isNew =
          previous !== null &&
          compareVersions(release.version, previous) > 0 &&
          compareVersions(release.version, APP_VERSION) <= 0;
        return (
          <section
            key={release.version}
            className={`release${isNew ? ' new' : ''}`}
            style={{ animationDelay: `${Math.min(i, 6) * 40}ms` }}
          >
            <header>
              <h3>{release.version}</h3>
              {release.version === APP_VERSION && (
                <span className="help-badge ok">{t('help.releases.installed')}</span>
              )}
              {isNew && (
                <span className="help-badge accent">
                  <Sparkles size={11} aria-hidden /> {t('help.releases.isNew')}
                </span>
              )}
              <span className="spacer" />
              <time dateTime={release.date ?? undefined}>{date(release.date)}</time>
            </header>
            {release.untranslated && untranslated && (
              <p className="faint release-untranslated">{untranslated}</p>
            )}
            {release.sections.map((section) => (
              <div key={section.title} className="release-section">
                <h4>{sectionTitle(section.title)}</h4>
                <ul>
                  {section.items.map((item, j) => (
                    <li key={j}>
                      <Inline text={item} onLink={setTopic} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
