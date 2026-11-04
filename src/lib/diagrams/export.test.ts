import { describe, expect, it } from 'vitest';
import { toMarkdown, toMermaid, toPlantUml, toSvg, type SvgPalette } from './export';
import { layoutGraph, layoutInput } from './layout';
import type { DiagramGraph } from './model';

const projects: DiagramGraph = {
  kind: 'projects',
  title: 'Contoso.Shop',
  nodes: [
    {
      id: 'api',
      label: 'Contoso.Shop.Api',
      kind: 'project',
      detail: 'net9.0',
      group: 'sf:src',
      cyclic: true,
    },
    { id: 'domain', label: 'Contoso.Shop.Domain', kind: 'project', group: 'sf:src', cyclic: true },
    { id: 'nuget:Serilog', label: 'Serilog', kind: 'nuget' },
  ],
  edges: [
    { id: 'a', from: 'api', to: 'domain', kind: 'reference', cyclic: true },
    { id: 'b', from: 'domain', to: 'api', kind: 'reference', cyclic: true },
    { id: 'c', from: 'api', to: 'nuget:Serilog', kind: 'package', label: '4.1.0' },
  ],
  groups: [{ id: 'sf:src', label: 'src', kind: 'solution-folder' }],
};

const classes: DiagramGraph = {
  kind: 'classes',
  title: 'Orders',
  nodes: [
    {
      id: 'order',
      label: 'Order',
      kind: 'class',
      members: [
        { name: '_lines', kind: 'field', type: 'List<OrderLine>', visibility: 'private' },
        {
          name: 'Create',
          kind: 'method',
          params: 'Guid customerId',
          type: 'Order',
          visibility: 'public',
          isStatic: true,
        },
      ],
    },
    { id: 'line', label: 'OrderLine', kind: 'class' },
    {
      id: 'repo',
      label: 'IOrderRepository',
      kind: 'interface',
      members: [
        {
          name: 'SaveAsync',
          kind: 'method',
          params: '',
          type: 'Task',
          visibility: 'public',
          isAbstract: true,
        },
      ],
    },
    { id: 'impl', label: 'OrderRepository', kind: 'class' },
    { id: 'base', label: 'Entity', kind: 'class', badges: ['abstract'] },
  ],
  edges: [
    { id: '1', from: 'order', to: 'line', kind: 'association', label: '_lines', many: true },
    { id: '2', from: 'impl', to: 'repo', kind: 'implements' },
    { id: '3', from: 'order', to: 'base', kind: 'inherits' },
  ],
  groups: [],
};

const PALETTE: SvgPalette = {
  background: 'var-bg',
  node: 'var-node',
  border: 'var-border',
  text: 'var-text',
  muted: 'var-muted',
  accent: 'var-accent',
  edge: 'var-edge',
  danger: 'var-danger',
  group: 'var-group',
  fontFamily: 'Inter',
  codeFamily: 'monospace',
};

describe('diagram exports', () => {
  it('writes a Mermaid flowchart with subgraphs, shapes and edge labels', () => {
    expect(toMermaid(projects)).toBe(`flowchart TB
  subgraph g0["src"]
    n0["Contoso.Shop.Api<br/>net9.0"]
    n1["Contoso.Shop.Domain"]
  end
  n2(["Serilog"])
  n0 -->|"cycle"| n1
  n1 -->|"cycle"| n0
  n0 -.->|"4.1.0"| n2
`);
    expect(toMarkdown(projects)).toMatch(
      /^# Contoso\.Shop\n\n```mermaid\nflowchart TB\n[\s\S]*\n```\n$/,
    );
  });

  it('writes a Mermaid class diagram: members, annotations, relations', () => {
    expect(toMermaid(classes)).toBe(`classDiagram
  class Order {
    -List~OrderLine~ _lines
    +Create(Guid customerId)$ Order
  }
  class OrderLine
  class IOrderRepository {
    <<interface>>
    +SaveAsync()* Task
  }
  class OrderRepository
  class Entity
  <<abstract>> Entity
  Order --> "*" OrderLine : _lines
  IOrderRepository <|.. OrderRepository
  Entity <|-- Order
`);
  });

  it('writes PlantUML', () => {
    const text = toPlantUml(classes);
    expect(text.startsWith('@startuml\ntitle Orders\n')).toBe(true);
    expect(text).toContain(
      'class "Order" as n0 {\n  -_lines : List<OrderLine>\n  {static} +Create(Guid customerId) : Order\n}',
    );
    expect(text).toContain(
      'interface "IOrderRepository" as n2 {\n  {abstract} +SaveAsync() : Task\n}',
    );
    expect(text).toContain('abstract class "Entity" as n4');
    expect(text).toContain('n0 --> "*" n1 : _lines');
    expect(text).toContain('n2 <|.. n3');
    expect(text).toContain('n4 <|-- n0');
    expect(text.endsWith('@enduml\n')).toBe(true);
    const flow = toPlantUml(projects);
    expect(flow).toContain('package "src" {\n  component "Contoso.Shop.Api\\nnet9.0" as n0');
    expect(flow).toContain('artifact "Serilog" as n2');
    expect(flow).toContain('n0 --> n1 : cycle');
    expect(flow).toContain('n0 ..> n2 : 4.1.0');
  });

  it('draws a standalone SVG with the colours given', () => {
    const graph = { ...classes, title: 'A <b> & "c"' };
    const svg = toSvg(graph, layoutGraph(layoutInput(graph)), PALETTE);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('<title>A &lt;b&gt; &amp; &quot;c&quot;</title>');
    expect(svg.match(/<g><rect /g)).toHaveLength(5);
    expect(svg).toContain('marker-end="url(#triangle)"');
    expect(svg).toContain('stroke-dasharray="5 4"');
    expect(svg).toContain('- _lines: List&lt;OrderLine&gt;');
    expect(svg).toContain('fill="var-node"');
    // Only the palette's colours: no colour written in the drawing itself.
    expect(svg).not.toMatch(/#[0-9a-f]{3,6}\b|rgb\(/i);
    expect(svg.endsWith('</svg>')).toBe(true);
  });
});
