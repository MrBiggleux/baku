import { describe, expect, it } from 'vitest';
import { applyTransform, parseXml, serializeXml, transformBase } from './xdt';

const WEB = `<?xml version="1.0" encoding="utf-8"?>
<!-- Intranet -->
<configuration>
  <appSettings>
    <add key="Environment" value="Development" />
    <add key="Feature.Beta" value="true" />
  </appSettings>
  <connectionStrings>
    <add name="Intranet" connectionString="Server=(localdb)\\MSSQLLocalDB;Database=Intranet" providerName="System.Data.SqlClient" />
  </connectionStrings>
  <system.web>
    <compilation debug="true" targetFramework="4.8" />
    <customErrors mode="Off" />
  </system.web>
</configuration>
`;

const RELEASE = `<?xml version="1.0" encoding="utf-8"?>
<configuration xmlns:xdt="http://schemas.microsoft.com/XML-Document-Transform">
  <appSettings>
    <add key="Environment" value="Production" xdt:Transform="SetAttributes" xdt:Locator="Match(key)" />
    <add key="Feature.Beta" xdt:Transform="Remove" xdt:Locator="Match(key)" />
    <add key="Telemetry" value="on" xdt:Transform="Insert" />
  </appSettings>
  <connectionStrings>
    <add name="Intranet" connectionString="Server=sql01;Database=Intranet" xdt:Transform="SetAttributes(connectionString)" xdt:Locator="Condition(@name='Intranet')" />
  </connectionStrings>
  <system.web>
    <compilation xdt:Transform="RemoveAttributes(debug)" />
    <customErrors mode="RemoteOnly" xdt:Transform="Replace" />
  </system.web>
</configuration>
`;

describe('XDT transforms', () => {
  it('parses and writes a document back as it was', () => {
    expect(serializeXml(parseXml(WEB))).toBe(WEB);
  });

  it('applies the usual transforms', () => {
    const { text, warnings } = applyTransform(WEB, RELEASE);
    expect(warnings).toEqual([]);
    expect(text).toContain('<add key="Environment" value="Production" />');
    expect(text).not.toContain('Feature.Beta');
    expect(text).toContain('    <add key="Telemetry" value="on" />\n  </appSettings>');
    expect(text).toContain('connectionString="Server=sql01;Database=Intranet" providerName');
    expect(text).toContain('<compilation targetFramework="4.8" />');
    expect(text).toContain('<customErrors mode="RemoteOnly" />');
    expect(text).not.toContain('xdt:');
    // Untouched parts keep their text.
    expect(text.startsWith('<?xml version="1.0" encoding="utf-8"?>\n<!-- Intranet -->')).toBe(true);
  });

  it('reports what the preview cannot apply', () => {
    const { warnings } = applyTransform(
      WEB,
      '<configuration xmlns:xdt="x"><appSettings><add xdt:Locator="XPath(//add[1])" xdt:Transform="Remove" /></appSettings></configuration>',
    );
    expect(warnings[0]).toMatch(/XPath/);
  });

  it('finds the file a transform applies to', () => {
    expect(transformBase('src/Web/Web.Release.config')).toBe('src/Web/Web.config');
    expect(transformBase('App.Debug.config')).toBe('App.config');
    expect(transformBase('src/Web/Web.config')).toBe(null);
  });
});
