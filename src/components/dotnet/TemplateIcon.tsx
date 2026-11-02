// Icon of a `dotnet new` template (issue #46): a tile in the style of Baku's project tiles, its
// glyph from the kind of project (lib/templateIcons.ts), its colour from the group (file icon
// colours `--ft-*`, dotnet.css), and the language as a badge (the C# / F# / VB project tiles).
// Decorative: the template's name is the label of its row.
import {
  AppWindow,
  Box,
  Braces,
  Cable,
  Cog,
  Component,
  FileCode2,
  FlaskConical,
  Globe,
  Layers,
  Library,
  ListChecks,
  Orbit,
  PanelsTopLeft,
  Smartphone,
  SquareTerminal,
  TestTube,
  TestTubes,
  type LucideIcon,
} from 'lucide-react';
import { memo } from 'react';
import { useThemeKind } from '../../hooks/useTheme';
import { fileIconUrl } from '../../lib/fileIcons';
import { languageTile, type TemplateCategory, type TemplateKind } from '../../lib/templateIcons';

const GLYPHS: Record<TemplateKind, LucideIcon> = {
  console: SquareTerminal,
  classlib: Library,
  web: Globe,
  webapi: Braces,
  mvc: Layers,
  razor: FileCode2,
  blazor: Component,
  worker: Cog,
  grpc: Cable,
  xunit: FlaskConical,
  nunit: TestTube,
  mstest: TestTubes,
  test: ListChecks,
  wpf: PanelsTopLeft,
  winforms: AppWindow,
  maui: Smartphone,
  aspire: Orbit,
  generic: Box,
};

// React tip: `memo` with plain string props, so the rows of a long list are not drawn again
// when only the selection or the filter changes elsewhere.
export const TemplateIcon = memo(function TemplateIcon({
  kind,
  category,
  language,
}: {
  kind: TemplateKind;
  category: TemplateCategory;
  language?: string;
}) {
  const light = useThemeKind() === 'light';
  const Glyph = GLYPHS[kind];
  const tile = languageTile(language);
  return (
    <span className="template-icon" data-template-kind={kind} data-category={category} aria-hidden>
      <Glyph size={18} strokeWidth={2} />
      {tile && <img className="template-language" src={fileIconUrl(tile, light)} alt="" />}
    </span>
  );
});
