// Icons and groups of the `dotnet new` project templates in the New project window (issue #46).
// Pure: the template's short name first (`webapp` is Razor Pages even though its tags say
// MVC), then its tags (`dotnet new list` classifications), then the generic tile.
import type { ProjectTemplate } from './types';

/** Kind of project a template makes, which gives its glyph. */
export type TemplateKind =
  | 'console'
  | 'classlib'
  | 'web'
  | 'webapi'
  | 'mvc'
  | 'razor'
  | 'blazor'
  | 'worker'
  | 'grpc'
  | 'xunit'
  | 'nunit'
  | 'mstest'
  | 'test'
  | 'wpf'
  | 'winforms'
  | 'maui'
  | 'aspire'
  | 'generic';

/** Group of the list, in display order. */
export const TEMPLATE_CATEGORIES = ['web', 'desktop', 'tests', 'libraries', 'other'] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

/**
 * Rules in priority order: tests before Aspire (`aspire-xunit` is a test project), Razor Pages
 * before MVC (`webapp` is tagged `Web/MVC/Razor Pages`), worker before web (tagged `Web`).
 */
const RULES: { kind: TemplateKind; short?: RegExp; tags: string[] }[] = [
  { kind: 'xunit', short: /xunit/, tags: ['xunit'] },
  { kind: 'nunit', short: /nunit/, tags: ['nunit'] },
  { kind: 'mstest', short: /mstest/, tags: ['mstest'] },
  { kind: 'test', tags: ['test'] },
  { kind: 'aspire', short: /^aspire/, tags: ['.net aspire', 'aspire'] },
  { kind: 'maui', short: /^maui/, tags: ['maui'] },
  { kind: 'wpf', short: /^wpf/, tags: ['wpf'] },
  { kind: 'winforms', short: /^winforms/, tags: ['winforms', 'windows forms'] },
  { kind: 'blazor', short: /blazor/, tags: ['blazor'] },
  { kind: 'grpc', short: /grpc/, tags: ['grpc'] },
  { kind: 'worker', short: /^worker/, tags: ['worker'] },
  { kind: 'webapi', short: /^webapi/, tags: ['web api', 'webapi', 'api'] },
  { kind: 'razor', short: /^(webapp|razor)/, tags: ['razor pages', 'razor'] },
  { kind: 'mvc', short: /^mvc$/, tags: ['mvc'] },
  { kind: 'web', short: /^(web|angular|react|reactredux|vue|vite:.*)$/, tags: ['web'] },
  { kind: 'console', short: /^console$/, tags: ['console'] },
  { kind: 'classlib', short: /^classlib$/, tags: ['library'] },
];

type TemplateInfo = Pick<ProjectTemplate, 'shortName' | 'tags'>;

const lowerTags = (template: TemplateInfo) => template.tags.map((tag) => tag.toLowerCase());

/** Kind of a template: by short name, else by tags, else `generic`. */
export function templateKind(template: TemplateInfo): TemplateKind {
  const short = template.shortName.toLowerCase();
  const byName = RULES.find((rule) => rule.short?.test(short));
  if (byName) return byName.kind;
  const tags = lowerTags(template);
  return RULES.find((rule) => rule.tags.some((tag) => tags.includes(tag)))?.kind ?? 'generic';
}

const WEB: TemplateKind[] = ['web', 'webapi', 'mvc', 'razor', 'blazor', 'grpc'];
const DESKTOP: TemplateKind[] = ['wpf', 'winforms', 'maui'];
const TESTS: TemplateKind[] = ['xunit', 'nunit', 'mstest', 'test'];

/**
 * Group of a template. Desktop libraries (`wpflib`, `mauilib`) stay with their platform; web
 * libraries (`razorclasslib`) and class libraries go to Libraries; a generic template tagged
 * `Desktop` goes to Desktop; console, worker and Aspire to Cloud and other.
 */
export function templateCategory(
  template: TemplateInfo,
  kind = templateKind(template),
): TemplateCategory {
  if (TESTS.includes(kind)) return 'tests';
  if (DESKTOP.includes(kind)) return 'desktop';
  const tags = lowerTags(template);
  if (kind === 'classlib' || (WEB.includes(kind) && tags.includes('library'))) return 'libraries';
  if (WEB.includes(kind)) return 'web';
  if (kind === 'generic' && tags.includes('desktop')) return 'desktop';
  return 'other';
}

export interface TemplateGroup {
  category: TemplateCategory;
  templates: ProjectTemplate[];
}

/** Templates by group, in the order of `TEMPLATE_CATEGORIES`, each keeping the given order. */
export function groupTemplates(templates: ProjectTemplate[]): TemplateGroup[] {
  const groups = new Map<TemplateCategory, ProjectTemplate[]>();
  for (const template of templates) {
    const category = templateCategory(template);
    const list = groups.get(category);
    if (list) list.push(template);
    else groups.set(category, [template]);
  }
  return TEMPLATE_CATEGORIES.filter((c) => groups.has(c)).map((category) => ({
    category,
    templates: groups.get(category) ?? [],
  }));
}

/** Project tile of a language (public/file-icons), used as the badge of a template. */
export function languageTile(language: string | undefined): string | null {
  switch (language?.toUpperCase()) {
    case 'C#':
      return 'project-csharp';
    case 'F#':
      return 'project-fsharp';
    case 'VB':
      return 'project-vb';
    default:
      return null;
  }
}
