import type { ReactNode } from 'react';
import { useT } from '../../i18n';
import { sectionKind, type ReleaseSection } from '../../lib/releaseNotes';

/** Plain text with its `code`. */
const withCode = (text: string): ReactNode =>
  text.split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));

/**
 * Sections of a version, their headings in the UI language: help and window of the updates. Apart
 * from `ReleaseNotes`, which imports the texts of the help: the window must not load them.
 *
 * React tip: `renderItem` is a "render prop", the parent decides how an item is drawn, so this
 * component needs none of what the parent imports (like a `Func<string, RenderFragment>`).
 */
export function ReleaseSections({
  sections,
  renderItem = withCode,
}: {
  sections: ReleaseSection[];
  renderItem?: (text: string) => ReactNode;
}) {
  const t = useT();
  return sections.map((section) => {
    const found = sectionKind(section.title);
    return (
      <div key={section.title} className="release-section">
        <h4>
          {found ? `${found.emoji} ${t(`help.releases.sections.${found.kind}`)}` : section.title}
        </h4>
        <ul>
          {section.items.map((item, i) => (
            <li key={i}>{renderItem(item)}</li>
          ))}
        </ul>
      </div>
    );
  });
}
