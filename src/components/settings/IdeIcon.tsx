// Badge of another IDE in the settings import (no product logo: initials on the colour of a
// file type of the palette, `--ft-*`).
import type { ImportSource } from '../../lib/types';

const BADGES: Record<ImportSource['ide'], { text: string; tone: string }> = {
  vscode: { text: 'VSC', tone: 'blue' },
  rider: { text: 'RD', tone: 'pink' },
  'visual-studio': { text: 'VS', tone: 'purple' },
};

export function IdeIcon({ ide }: { ide: ImportSource['ide'] }) {
  const badge = BADGES[ide];
  return (
    <span className={`ide-badge tone-${badge.tone}`} aria-hidden>
      {badge.text}
    </span>
  );
}
