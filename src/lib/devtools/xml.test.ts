import { describe, expect, it } from 'vitest';
import { formatXml, minifyXml, parseXml, xmlStats } from './xml';

const nodes = (text: string) => {
  const r = parseXml(text);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.nodes;
};

describe('xml tool', () => {
  const DOC = `<?xml version="1.0" encoding="utf-8"?>
<!-- settings -->
<configuration><appSettings><add key="a" value="1 &amp; 2"/><add key='b' value="x"></add></appSettings>
<p>Hello <b>world</b>!</p><pre xml:space="preserve">  a
    b</pre><code><![CDATA[x < y]]></code><empty></empty></configuration>`;

  it('formats, keeping mixed content, preserved space and CDATA', () => {
    expect(formatXml(nodes(DOC), { indent: 2, attributesOnLines: false }))
      .toBe(`<?xml version="1.0" encoding="utf-8"?>
<!-- settings -->
<configuration>
  <appSettings>
    <add key="a" value="1 &amp; 2" />
    <add key='b' value="x"></add>
  </appSettings>
  <p>Hello <b>world</b>!</p>
  <pre xml:space="preserve">  a
    b</pre>
  <code><![CDATA[x < y]]></code>
  <empty></empty>
</configuration>
`);
    expect(
      formatXml(nodes('<a><b x="1" y="2" /></a>'), { indent: '\t', attributesOnLines: true }),
    ).toBe('<a>\n\t<b x="1"\n\t   y="2" />\n</a>\n');
    expect(minifyXml(nodes(DOC), { comments: false })).toBe(
      '<?xml version="1.0" encoding="utf-8"?><configuration><appSettings><add key="a" value="1 &amp; 2"/><add key=\'b\' value="x"></add></appSettings><p>Hello <b>world</b>!</p><pre xml:space="preserve">  a\n    b</pre><code><![CDATA[x < y]]></code><empty></empty></configuration>',
    );
    expect(xmlStats(nodes(DOC))).toEqual({ elements: 9, attributes: 5, depth: 3 });
  });

  it('reports well-formedness errors where they are', () => {
    const at = (text: string) => {
      const r = parseXml(text);
      return r.ok ? null : [r.error.code, r.error.line, r.error.column, r.error.name ?? null];
    };
    expect(at('<a>\n  <b>\n</a>')).toEqual(['mismatched-tag', 3, 1, 'a']);
    expect(at('<a><b></b>')).toEqual(['unclosed-tag', 1, 1, 'a']);
    expect(at('<a/><b/>')).toEqual(['several-roots', 1, 5, null]);
    expect(at('<a x="1" x="2"/>')).toEqual(['duplicate-attribute', 1, 10, 'x']);
    expect(at('<a x=1/>')).toEqual(['unquoted-attribute', 1, 6, 'x']);
    expect(at('<a>Tom & Jerry</a>')).toEqual(['invalid-entity', 1, 8, '&']);
    expect(at('<a>&nbsp;&#160;&#xA0;</a>')).toBeNull();
    expect(at('<a><!-- a -- b --></a>')).toEqual(['double-dash-in-comment', 1, 11, null]);
    expect(at('\n<?xml version="1.0"?><a/>')).toEqual(['misplaced-declaration', 2, 1, null]);
    expect(at('text<a/>')).toEqual(['text-outside-root', 1, 1, null]);
    expect(at('')).toEqual(['no-root', 1, 1, null]);
    expect(at('</a>')).toEqual(['unexpected-close', 1, 1, 'a']);
    expect(at('<a b="<"/>')).toEqual(['lt-in-attribute', 1, 7, 'b']);
    expect(at('<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>')).toBeNull();
    expect(parseXml('<a/><b/>text', { fragment: true }).ok).toBe(true);
  });
});
