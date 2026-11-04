// Exports of the diagrams (issue #54): Mermaid (shown by the Markdown preview: `flowchart` for
// projects and usages, `classDiagram` for classes), PlantUML text, and a standalone SVG drawn
// from the layout with the colours of the palette resolved (the PNG is that SVG rasterised by
// the viewer). Pure and tested.
import { memberText, METRICS, type LayoutResult } from './layout';
import type { DiagramEdge, DiagramGraph, DiagramNode, Member, Visibility } from './model';

/** Short ids for the text formats (`n0`, `n1`…), stable for a graph. */
function shortIds(graph: DiagramGraph) {
  return new Map(graph.nodes.map((n, i) => [n.id, `n${i}`]));
}

/** Mermaid label text: quotes and markup characters as entities. */
const mermaidText = (text: string) =>
  text.replace(/"/g, '#quot;').replace(/[<>]/g, (c) => (c === '<' ? '#lt;' : '#gt;'));

/** Mermaid writes generics with tildes: `List~OrderLine~`. */
const mermaidType = (type: string) =>
  type
    .replace(/</g, '~')
    .replace(/>/g, '~')
    .replace(/[[\]]/g, (c) => (c === '[' ? '[' : ']'));

const VISIBILITY: Record<Visibility, string> = {
  public: '+',
  protected: '#',
  internal: '~',
  private: '-',
};

const ARROW: Record<DiagramEdge['kind'], string> = {
  reference: '-->',
  package: '-.->',
  inherits: '-->',
  implements: '-.->',
  association: '-->',
  calls: '-->',
  references: '-.->',
};

function nodeLabel(node: DiagramNode) {
  const lines = [node.label];
  if (node.detail) lines.push(node.detail);
  if (node.folded) lines.push(`+${node.folded.count}`);
  return lines;
}

/** Mermaid flowchart of projects or usages, groups as subgraphs. */
function mermaidFlowchart(graph: DiagramGraph): string {
  const ids = shortIds(graph);
  const direction = graph.kind === 'usages' ? 'LR' : 'TB';
  const out = [`flowchart ${direction}`];
  const groupIds = new Map(graph.groups.map((g, i) => [g.id, `g${i}`]));
  const children = new Map<string | undefined, { groups: string[]; nodes: DiagramNode[] }>();
  const slot = (key: string | undefined) => {
    let found = children.get(key);
    if (!found) children.set(key, (found = { groups: [], nodes: [] }));
    return found;
  };
  for (const g of graph.groups)
    slot(g.parent && groupIds.has(g.parent) ? g.parent : undefined).groups.push(g.id);
  for (const n of graph.nodes)
    slot(n.group && groupIds.has(n.group) ? n.group : undefined).nodes.push(n);
  const labels = new Map(graph.groups.map((g) => [g.id, g.label]));
  const write = (key: string | undefined, indent: string) => {
    const here = children.get(key);
    if (!here) return;
    for (const group of here.groups) {
      out.push(
        `${indent}subgraph ${groupIds.get(group)}["${mermaidText(labels.get(group) ?? group)}"]`,
      );
      write(group, `${indent}  `);
      out.push(`${indent}end`);
    }
    for (const node of here.nodes) {
      const text = nodeLabel(node).map(mermaidText).join('<br/>');
      const shape = node.kind === 'nuget' || node.kind === 'npm' ? ['([', '])'] : ['[', ']'];
      out.push(`${indent}${ids.get(node.id)}${shape[0]}"${text}"${shape[1]}`);
    }
  };
  write(undefined, '  ');
  for (const edge of graph.edges) {
    const from = ids.get(edge.from);
    const to = ids.get(edge.to);
    if (!from || !to) continue;
    const label = edge.cyclic ? 'cycle' : edge.label;
    const arrow = ARROW[edge.kind];
    out.push(`  ${from} ${arrow}${label ? `|"${mermaidText(label)}"|` : ''} ${to}`);
  }
  return `${out.join('\n')}\n`;
}

function mermaidMember(m: Member) {
  const visibility = m.visibility ? VISIBILITY[m.visibility] : '';
  const suffix = m.isAbstract ? '*' : m.isStatic ? '$' : '';
  if (m.kind === 'method' || m.kind === 'constructor')
    return `${visibility}${m.name}(${mermaidType(m.params ?? '')})${suffix}${m.type ? ` ${mermaidType(m.type)}` : ''}`;
  if (m.kind === 'enum-member') return m.name;
  return `${visibility}${m.type ? `${mermaidType(m.type)} ` : ''}${m.name}${suffix}`;
}

/** Mermaid class names: letters, digits and `_` (others replaced). */
const className = (label: string) => label.replace(/[^\w]/g, '_');

function mermaidClasses(graph: DiagramGraph): string {
  const out = ['classDiagram'];
  const names = new Map<string, string>();
  const used = new Set<string>();
  for (const node of graph.nodes) {
    let name = className(node.label);
    for (let i = 2; used.has(name); i++) name = `${className(node.label)}_${i}`;
    used.add(name);
    names.set(node.id, name);
    const members = node.members ?? [];
    out.push(`  class ${name}${members.length ? ' {' : ''}`);
    const annotation =
      node.kind === 'interface'
        ? 'interface'
        : node.kind === 'enum'
          ? 'enumeration'
          : node.badges?.includes('abstract')
            ? 'abstract'
            : node.kind === 'record' || node.kind === 'struct'
              ? node.kind
              : null;
    if (members.length) {
      if (annotation) out.push(`    <<${annotation}>>`);
      for (const m of members) out.push(`    ${mermaidMember(m)}`);
      out.push('  }');
    } else if (annotation) out.push(`  <<${annotation}>> ${name}`);
  }
  for (const edge of graph.edges) {
    const from = names.get(edge.from);
    const to = names.get(edge.to);
    if (!from || !to) continue;
    if (edge.kind === 'inherits') out.push(`  ${to} <|-- ${from}`);
    else if (edge.kind === 'implements') out.push(`  ${to} <|.. ${from}`);
    else
      out.push(
        `  ${from} --> ${edge.many ? '"*" ' : ''}${to}${edge.label ? ` : ${className(edge.label)}` : ''}`,
      );
  }
  return `${out.join('\n')}\n`;
}

/** Mermaid text of a diagram. */
export function toMermaid(graph: DiagramGraph): string {
  return graph.kind === 'classes' ? mermaidClasses(graph) : mermaidFlowchart(graph);
}

/** The Mermaid text in a Markdown document (the preview draws it). */
export const toMarkdown = (graph: DiagramGraph) =>
  `# ${graph.title}\n\n\`\`\`mermaid\n${toMermaid(graph)}\`\`\`\n`;

const plantText = (text: string) => text.replace(/"/g, "'");

/** PlantUML text of a diagram. */
export function toPlantUml(graph: DiagramGraph): string {
  const ids = shortIds(graph);
  const out = ['@startuml', `title ${plantText(graph.title)}`];
  if (graph.kind !== 'classes')
    out.push(graph.kind === 'usages' ? 'left to right direction' : 'top to bottom direction');
  const groupLabels = new Map(graph.groups.map((g) => [g.id, g]));
  const byGroup = new Map<string | undefined, DiagramNode[]>();
  for (const node of graph.nodes) {
    const key = node.group && groupLabels.has(node.group) ? node.group : undefined;
    byGroup.set(key, [...(byGroup.get(key) ?? []), node]);
  }
  const childGroups = (parent: string | undefined) =>
    graph.groups.filter(
      (g) => (g.parent && groupLabels.has(g.parent) ? g.parent : undefined) === parent,
    );
  const nodeLine = (node: DiagramNode, indent: string) => {
    const id = ids.get(node.id)!;
    if (graph.kind === 'classes') {
      const keyword =
        node.kind === 'interface'
          ? 'interface'
          : node.kind === 'enum'
            ? 'enum'
            : node.badges?.includes('abstract')
              ? 'abstract class'
              : 'class';
      const stereotype =
        node.kind === 'record' || node.kind === 'struct' ? ` <<${node.kind}>>` : '';
      const members = node.members ?? [];
      out.push(
        `${indent}${keyword} "${plantText(node.label)}" as ${id}${stereotype}${members.length ? ' {' : ''}`,
      );
      if (!members.length) return;
      for (const m of members) {
        const visibility = m.visibility ? VISIBILITY[m.visibility] : '';
        const modifiers = `${m.isStatic ? '{static} ' : ''}${m.isAbstract ? '{abstract} ' : ''}`;
        const text =
          m.kind === 'method' || m.kind === 'constructor'
            ? `${m.name}(${m.params ?? ''})${m.type ? ` : ${m.type}` : ''}`
            : m.kind === 'enum-member'
              ? m.name
              : `${m.name}${m.type ? ` : ${m.type}` : ''}`;
        out.push(`${indent}  ${modifiers}${m.kind === 'enum-member' ? '' : visibility}${text}`);
      }
      out.push(`${indent}}`);
      return;
    }
    const element =
      node.kind === 'nuget' || node.kind === 'npm'
        ? 'artifact'
        : node.kind === 'folder'
          ? 'folder'
          : 'component';
    const label = nodeLabel(node).map(plantText).join('\\n');
    out.push(`${indent}${element} "${label}" as ${id}`);
  };
  const write = (group: string | undefined, indent: string) => {
    for (const child of childGroups(group)) {
      out.push(
        `${indent}${graph.kind === 'classes' ? 'namespace' : 'package'} "${plantText(child.label)}" {`,
      );
      write(child.id, `${indent}  `);
      out.push(`${indent}}`);
    }
    for (const node of byGroup.get(group) ?? []) nodeLine(node, indent);
  };
  write(undefined, '');
  for (const edge of graph.edges) {
    const from = ids.get(edge.from);
    const to = ids.get(edge.to);
    if (!from || !to) continue;
    if (edge.kind === 'inherits') out.push(`${to} <|-- ${from}`);
    else if (edge.kind === 'implements') out.push(`${to} <|.. ${from}`);
    else {
      const arrow = edge.kind === 'package' || edge.kind === 'references' ? '..>' : '-->';
      const many = edge.many ? ' "*"' : '';
      const label = edge.cyclic ? 'cycle' : edge.label;
      out.push(`${from} ${arrow}${many} ${to}${label ? ` : ${plantText(label)}` : ''}`);
    }
  }
  out.push('@enduml');
  return `${out.join('\n')}\n`;
}

/** Colours and fonts of the SVG, read from the palette by the viewer. */
export interface SvgPalette {
  background: string;
  node: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  edge: string;
  danger: string;
  group: string;
  fontFamily: string;
  codeFamily: string;
}

const xml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Trims a text to the width of a node (the measure of the layout). */
function fit(text: string, width: number, char: number) {
  const max = Math.max(3, Math.floor(width / char));
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const memberLine = (m: Member) =>
  `${m.visibility ? VISIBILITY[m.visibility] : ' '} ${memberText(m)}${m.isStatic ? ' (static)' : ''}`;

/** A standalone SVG of the diagram as laid out. */
export function toSvg(graph: DiagramGraph, layout: LayoutResult, palette: SvgPalette): string {
  const { padX, title, detail, member, section, groupHead, char } = METRICS;
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const edges = new Map(graph.edges.map((e) => [e.id, e]));
  const groups = new Map(graph.groups.map((g) => [g.id, g]));
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" font-family="${xml(palette.fontFamily)}" font-size="12">`,
    `<title>${xml(graph.title)}</title>`,
    '<defs>',
    `<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9" fill="none" stroke="${palette.edge}" stroke-width="1.4"/></marker>`,
    `<marker id="triangle" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="11" markerHeight="11" orient="auto-start-reverse"><path d="M1,1 L11,6 L1,11 z" fill="${palette.background}" stroke="${palette.edge}" stroke-width="1.2"/></marker>`,
    '</defs>',
    `<rect width="100%" height="100%" fill="${palette.background}"/>`,
  );
  for (const box of layout.groups) {
    const group = groups.get(box.id);
    parts.push(
      `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="8" fill="${palette.group}" stroke="${palette.border}" stroke-dasharray="4 3"/>`,
      `<text x="${box.x + 10}" y="${box.y + groupHead - 6}" fill="${palette.muted}" font-weight="600">${xml(fit(group?.label ?? box.id, box.w - 20, char))}</text>`,
    );
  }
  for (const path of layout.edges) {
    const edge = edges.get(path.id);
    if (!edge || path.points.length < 2) continue;
    const d = path.points.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ');
    const dashed =
      edge.kind === 'implements' || edge.kind === 'package' || edge.kind === 'references';
    const marker = edge.kind === 'inherits' || edge.kind === 'implements' ? 'triangle' : 'arrow';
    const color = edge.cyclic ? palette.danger : palette.edge;
    parts.push(
      `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.3"${dashed ? ' stroke-dasharray="5 4"' : ''} marker-end="url(#${marker})"/>`,
    );
    const label = edge.many ? `${edge.label ?? ''} *`.trim() : edge.label;
    if (label) {
      const [x, y] = path.points[Math.floor(path.points.length / 2)];
      parts.push(
        `<text x="${x + 4}" y="${y - 4}" fill="${palette.muted}" font-size="11">${xml(label)}</text>`,
      );
    }
  }
  for (const box of layout.nodes) {
    const node = nodes.get(box.id);
    if (!node) continue;
    const stroke = node.cyclic ? palette.danger : node.root ? palette.accent : palette.border;
    parts.push(
      `<g><rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="6" fill="${palette.node}" stroke="${stroke}" stroke-width="${node.root ? 2 : 1.2}"${node.context || node.kind.startsWith('external') ? ' stroke-dasharray="4 3"' : ''}/>`,
    );
    let y = box.y + title;
    const badges = node.badges?.length ? `  ${node.badges.join(' ')}` : '';
    parts.push(
      `<text x="${box.x + padX}" y="${y - 4}" fill="${palette.text}" font-weight="600">${xml(fit(node.label + badges, box.w - 2 * padX, char))}</text>`,
    );
    if (node.detail) {
      y += detail;
      parts.push(
        `<text x="${box.x + padX}" y="${y - 6}" fill="${palette.muted}" font-size="11">${xml(fit(node.detail, box.w - 2 * padX, char * 0.92))}</text>`,
      );
    }
    const members = node.members ?? [];
    const fields = members.filter((m) => m.kind !== 'method' && m.kind !== 'constructor');
    const methods = members.filter((m) => m.kind === 'method' || m.kind === 'constructor');
    for (const list of [fields, methods]) {
      if (!list.length) continue;
      parts.push(
        `<line x1="${box.x}" x2="${box.x + box.w}" y1="${y + 2}" y2="${y + 2}" stroke="${palette.border}"/>`,
      );
      y += section;
      for (const m of list) {
        y += member;
        const style = `${m.isStatic ? ' text-decoration="underline"' : ''}${m.isAbstract ? ' font-style="italic"' : ''}`;
        parts.push(
          `<text x="${box.x + padX}" y="${y - 4}" fill="${palette.text}" font-family="${xml(palette.codeFamily)}" font-size="11.5"${style}>${xml(fit(memberLine(m), box.w - 2 * padX, METRICS.codeChar))}</text>`,
        );
      }
    }
    parts.push('</g>');
  }
  parts.push('</svg>');
  return parts.join('\n');
}
