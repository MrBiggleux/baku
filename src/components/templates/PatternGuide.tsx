// The Guide tab of the "New from pattern" dialog (issue #97): what the selected pattern is for,
// when to use it and when not, an example, common pitfalls, and related patterns (links that
// select them). The texts come from the template's `guide` (template.json).
import { AlertTriangle, CircleCheck, CircleSlash, Lightbulb } from 'lucide-react';
import type { ReactNode } from 'react';
import { useT } from '../../i18n';
import { withCode } from './withCode';
import { textIn, type ManifestText, type TemplateManifest } from '../../lib/templates/manifest';

export function PatternGuide({
  manifest,
  language,
  titleOf,
  onSelect,
}: {
  manifest: TemplateManifest;
  language: string;
  /** Title of a related template (`null`: not in the catalogue of this workspace). */
  titleOf(id: string): string | null;
  onSelect(id: string): void;
}) {
  const t = useT();
  const guide = manifest.guide;
  if (!guide) return <p className="faint pattern-guide-none">{t('patterns.guide.none')}</p>;
  const related = (guide.related ?? []).flatMap((id) => {
    const title = titleOf(id);
    return title ? [{ id, title }] : [];
  });
  return (
    <div className="pattern-guide">
      <p className="pattern-guide-intent">{withCode(textIn(guide.intent, language))}</p>
      <div className="pattern-guide-columns">
        <GuideList
          kind="use"
          title={t('patterns.guide.useWhen')}
          icon={<CircleCheck size={14} aria-hidden />}
          items={guide.useWhen}
          language={language}
        />
        <GuideList
          kind="avoid"
          title={t('patterns.guide.avoidWhen')}
          icon={<CircleSlash size={14} aria-hidden />}
          items={guide.avoidWhen}
          language={language}
        />
      </div>
      <section className="pattern-guide-example">
        <h4>
          <Lightbulb size={14} aria-hidden /> {t('patterns.guide.example')}
        </h4>
        <p>{withCode(textIn(guide.example, language))}</p>
      </section>
      {!!guide.pitfalls?.length && (
        <GuideList
          kind="pitfall"
          title={t('patterns.guide.pitfalls')}
          icon={<AlertTriangle size={14} aria-hidden />}
          items={guide.pitfalls}
          language={language}
        />
      )}
      {related.length > 0 && (
        <section className="pattern-guide-related">
          <h4>{t('patterns.guide.related')}</h4>
          <ul>
            {related.map((r) => (
              <li key={r.id}>
                <button type="button" className="pattern-related" onClick={() => onSelect(r.id)}>
                  {r.title}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function GuideList({
  kind,
  title,
  icon,
  items,
  language,
}: {
  kind: 'use' | 'avoid' | 'pitfall';
  title: string;
  icon: ReactNode;
  items: ManifestText[];
  language: string;
}) {
  return (
    <section className={`pattern-guide-list ${kind}`}>
      <h4>{title}</h4>
      <ul>
        {items.map((item, index) => (
          <li key={index}>
            <span className="pattern-guide-icon">{icon}</span>
            <span>{withCode(textIn(item, language))}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
