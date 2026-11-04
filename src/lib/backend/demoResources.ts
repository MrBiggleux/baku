/*
 * Demo of the file nesting (issue #61) and of the .resx / .settings editors and the appsettings
 * view (issue #62): resource files of Contoso.Shop.Api (French and Serbian cultures, a missing
 * translation, an image), the legacy WPF tool of Tailspin.Intranet with its `Settings.settings`,
 * `App.config` and VS-generated `Designer.cs` files, appsettings for Development and Production,
 * and the engine methods (nesting sources, base64 reads, generators) simulated in memory.
 * Self-contained: the engine chunk must not import the UI's modules (scripts/check-bundle.mjs).
 */
import type { DependentFile, GeneratedFiles } from '../types';
import { NETFX_ROOT } from './demoNetfxData';

export const SHOP_ROOT = '/demo/contoso-shop';
const API = 'src/Contoso.Shop.Api';
const ADMIN = 'tools/Tailspin.Intranet.Admin';

/** Header that Visual Studio's `ResXResourceWriter` writes (schema and `resheader`s). */
export const RESX_HEADER = `<?xml version="1.0" encoding="utf-8"?>
<root>
  <!--
    Microsoft ResX Schema

    Version 2.0

    The primary goals of this format is to allow a simple XML format
    that is mostly human readable. The generation and parsing of the
    various data types are done through the TypeConverter classes
    associated with the data types.

    Example:

    ... ado.net/XML headers & schema ...
    <resheader name="resmimetype">text/microsoft-resx</resheader>
    <resheader name="version">2.0</resheader>
    <data name="Name1"><value>this is my long string</value><comment>this is a comment</comment></data>
    <data name="Color1" type="System.Drawing.Color, System.Drawing">Blue</data>
  -->
  <xsd:schema id="root" xmlns="" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:msdata="urn:schemas-microsoft-com:xml-msdata">
    <xsd:import namespace="http://www.w3.org/XML/1998/namespace" />
    <xsd:element name="root" msdata:IsDataSet="true">
      <xsd:complexType>
        <xsd:choice maxOccurs="unbounded">
          <xsd:element name="metadata">
            <xsd:complexType>
              <xsd:sequence>
                <xsd:element name="value" type="xsd:string" minOccurs="0" />
              </xsd:sequence>
              <xsd:attribute name="name" use="required" type="xsd:string" />
              <xsd:attribute name="type" type="xsd:string" />
              <xsd:attribute name="mimetype" type="xsd:string" />
              <xsd:attribute ref="xml:space" />
            </xsd:complexType>
          </xsd:element>
          <xsd:element name="assembly">
            <xsd:complexType>
              <xsd:attribute name="alias" type="xsd:string" />
              <xsd:attribute name="name" type="xsd:string" />
            </xsd:complexType>
          </xsd:element>
          <xsd:element name="data">
            <xsd:complexType>
              <xsd:sequence>
                <xsd:element name="value" type="xsd:string" minOccurs="0" msdata:Ordinal="1" />
                <xsd:element name="comment" type="xsd:string" minOccurs="0" msdata:Ordinal="2" />
              </xsd:sequence>
              <xsd:attribute name="name" type="xsd:string" use="required" msdata:Ordinal="1" />
              <xsd:attribute name="type" type="xsd:string" msdata:Ordinal="3" />
              <xsd:attribute name="mimetype" type="xsd:string" msdata:Ordinal="4" />
              <xsd:attribute ref="xml:space" />
            </xsd:complexType>
          </xsd:element>
          <xsd:element name="resheader">
            <xsd:complexType>
              <xsd:sequence>
                <xsd:element name="value" type="xsd:string" minOccurs="0" msdata:Ordinal="1" />
              </xsd:sequence>
              <xsd:attribute name="name" type="xsd:string" use="required" />
            </xsd:complexType>
          </xsd:element>
        </xsd:choice>
      </xsd:complexType>
    </xsd:element>
  </xsd:schema>
  <resheader name="resmimetype">
    <value>text/microsoft-resx</value>
  </resheader>
  <resheader name="version">
    <value>2.0</value>
  </resheader>
  <resheader name="reader">
    <value>System.Resources.ResXResourceReader, System.Windows.Forms, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089</value>
  </resheader>
  <resheader name="writer">
    <value>System.Resources.ResXResourceWriter, System.Windows.Forms, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089</value>
  </resheader>
`;

/** A `.resx` with string resources `[name, value, comment?]` and extra elements. */
function resx(strings: [string, string, string?][], extra = ''): string {
  const data = strings
    .map(
      ([name, value, comment]) =>
        `  <data name="${name}" xml:space="preserve">\n    <value>${value}</value>${comment ? `\n    <comment>${comment}</comment>` : ''}\n  </data>\n`,
    )
    .join('');
  return `${RESX_HEADER}${extra}${data}</root>`;
}

/** 16 × 16 PNG of the demo's logo (an orange square with a white bar). */
const LOGO_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAH0lEQVR42mN4kaXznxLMMGoAlQ0gFgxnA0bTwQAZAADKxbj3IS5SiAAAAABJRU5ErkJggg==';

const LOGO_DATA = `  <assembly alias="System.Drawing" name="System.Drawing, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a" />
  <data name="Logo" type="System.Drawing.Bitmap, System.Drawing" mimetype="application/x-microsoft.net.object.bytearray.base64">
    <value>
        ${LOGO_PNG}
</value>
    <comment>Shown in the order e-mails.</comment>
  </data>
  <data name="Banner" type="System.Resources.ResXFileRef, System.Windows.Forms">
    <value>..\\wwwroot\\banner.svg;System.Byte[], mscorlib, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089</value>
  </data>
`;

const SHARED = `${API}/Resources/SharedResource`;
const ADMIN_RESOURCES = `${ADMIN}/Properties/Resources`;

/** Contents of the demo files of this module, by root and path. */
export const DEMO_RESOURCE_CONTENTS: Record<string, Record<string, string>> = {
  [SHOP_ROOT]: {
    [`${SHARED}.resx`]: resx(
      [
        ['CheckoutTitle', 'Checkout'],
        ['OrderConfirmed', 'Your order {0} is confirmed.', '{0}: order number'],
        ['OrderShipped', 'Your order has shipped.\nTrack it from your account.'],
        ['OutOfStock', '{0} is out of stock.', '{0}: product name'],
        ['PaymentDeclined', 'The payment was declined.'],
      ],
      LOGO_DATA,
    ),
    [`${SHARED}.fr.resx`]: resx([
      ['CheckoutTitle', 'Paiement'],
      ['OrderConfirmed', 'Votre commande {0} est confirmée.'],
      ['OrderShipped', 'Votre commande est expédiée.\nSuivez-la depuis votre compte.'],
      ['OutOfStock', '{0} est en rupture de stock.'],
      ['PaymentDeclined', 'Le paiement a été refusé.'],
    ]),
    // `OutOfStock` is not translated yet: the editor shows the missing translation.
    [`${SHARED}.sr-Latn.resx`]: resx([
      ['CheckoutTitle', 'Plaćanje'],
      ['OrderConfirmed', 'Vaša porudžbina {0} je potvrđena.'],
      ['OrderShipped', 'Vaša porudžbina je poslata.\nPratite je sa svog naloga.'],
      ['PaymentDeclined', 'Plaćanje je odbijeno.'],
    ]),
    [`${SHARED}.Designer.cs`]: '// <auto-generated />\n',
    [`${API}/wwwroot/banner.svg`]:
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="32" viewBox="0 0 120 32"><rect width="120" height="32" rx="6" fill="#2f6fde"/><text x="60" y="21" font-family="sans-serif" font-size="14" fill="#fff" text-anchor="middle">Contoso</text></svg>\n',
    // Nested under their source in the explorer (built-in rules).
    [`${API}/wwwroot/css/site.scss`]:
      '$accent: #2f6fde;\n\n.checkout {\n  h1 {\n    color: $accent;\n  }\n}\n',
    [`${API}/wwwroot/css/site.css`]: '.checkout h1 {\n  color: #2f6fde;\n}\n',
    [`${API}/wwwroot/css/site.min.css`]: '.checkout h1{color:#2f6fde}\n',
    [`${API}/wwwroot/css/site.css.map`]:
      '{"version":3,"sources":["site.scss"],"names":[],"mappings":"AAEA"}\n',
    // Production settings over the demo's appsettings.json (demoFiles.ts).
    [`${API}/appsettings.Production.json`]: `{
  "Logging": {
    "LogLevel": {
      "Microsoft.AspNetCore": "Error"
    }
  },
  "AllowedHosts": "shop.contoso.example",
  "ConnectionStrings": {
    "Shop": "Server=sql.contoso.example;Database=ContosoShop;Authentication=Active Directory Default"
  },
  "Shop": {
    "Features": [ "express-delivery" ],
    "Maintenance": false,
  }
}
`,
  },
  [NETFX_ROOT]: {
    [`${ADMIN}/Tailspin.Intranet.Admin.csproj`]: `<?xml version="1.0" encoding="utf-8"?>
<Project ToolsVersion="15.0" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">
  <PropertyGroup>
    <OutputType>WinExe</OutputType>
    <RootNamespace>Tailspin.Intranet.Admin</RootNamespace>
    <AssemblyName>Tailspin.Intranet.Admin</AssemblyName>
    <TargetFrameworkVersion>v4.8</TargetFrameworkVersion>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="MainWindow.xaml.cs">
      <DependentUpon>MainWindow.xaml</DependentUpon>
    </Compile>
    <Compile Include="Properties\\Resources.Designer.cs">
      <AutoGen>True</AutoGen>
      <DesignTime>True</DesignTime>
      <DependentUpon>Resources.resx</DependentUpon>
    </Compile>
    <Compile Include="Properties\\Settings.Designer.cs">
      <AutoGen>True</AutoGen>
      <DependentUpon>Settings.settings</DependentUpon>
      <DesignTimeSharedInput>True</DesignTimeSharedInput>
    </Compile>
    <EmbeddedResource Include="Properties\\Resources.resx">
      <Generator>ResXFileCodeGenerator</Generator>
      <LastGenOutput>Resources.Designer.cs</LastGenOutput>
    </EmbeddedResource>
    <None Include="App.config" />
    <None Include="Properties\\Settings.settings">
      <Generator>SettingsSingleFileGenerator</Generator>
      <LastGenOutput>Settings.Designer.cs</LastGenOutput>
    </None>
  </ItemGroup>
</Project>
`,
    [`${ADMIN_RESOURCES}.resx`]: resx([
      ['ReportsTitle', 'Reports'],
      ['SyncFailed', 'The synchronisation failed: {0}', '{0}: error message'],
    ]),
    [`${ADMIN_RESOURCES}.Designer.cs`]: '// <auto-generated />\n',
    [`${ADMIN}/Properties/Settings.settings`]: `<?xml version='1.0' encoding='utf-8'?>
<SettingsFile xmlns="http://schemas.microsoft.com/VisualStudio/2004/01/settings" CurrentProfile="(Default)" GeneratedClassNamespace="Tailspin.Intranet.Admin.Properties" GeneratedClassName="Settings">
  <Profiles />
  <Settings>
    <Setting Name="ReportsFolder" Type="System.String" Scope="User">
      <Value Profile="(Default)">C:\\Reports</Value>
    </Setting>
    <Setting Name="PageSize" Type="System.Int32" Scope="Application">
      <Value Profile="(Default)">50</Value>
    </Setting>
    <Setting Name="ShowArchived" Type="System.Boolean" Scope="User">
      <Value Profile="(Default)">False</Value>
    </Setting>
    <Setting Name="RecentServers" Type="System.Collections.Specialized.StringCollection" Scope="User">
      <Value Profile="(Default)">&lt;?xml version="1.0" encoding="utf-16"?&gt;
&lt;ArrayOfString xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"&gt;
  &lt;string&gt;intranet-sql01&lt;/string&gt;
  &lt;string&gt;intranet-sql02&lt;/string&gt;
&lt;/ArrayOfString&gt;</Value>
    </Setting>
    <Setting Name="IntranetDb" Type="(Connection string)" Scope="Application">
      <DesignTimeValue Profile="(Default)">&lt;?xml version="1.0" encoding="utf-16"?&gt;
&lt;SerializableConnectionString xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"&gt;
  &lt;ConnectionString&gt;Data Source=intranet-sql01;Initial Catalog=Intranet;Integrated Security=True&lt;/ConnectionString&gt;
  &lt;ProviderName&gt;System.Data.SqlClient&lt;/ProviderName&gt;
&lt;/SerializableConnectionString&gt;</DesignTimeValue>
      <Value Profile="(Default)">Data Source=intranet-sql01;Initial Catalog=Intranet;Integrated Security=True</Value>
    </Setting>
  </Settings>
</SettingsFile>
`,
    [`${ADMIN}/Properties/Settings.Designer.cs`]: '// <auto-generated />\n',
    [`${ADMIN}/App.config`]: `<?xml version="1.0" encoding="utf-8"?>
<configuration>
    <configSections>
        <sectionGroup name="userSettings" type="System.Configuration.UserSettingsGroup, System, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089" >
            <section name="Tailspin.Intranet.Admin.Properties.Settings" type="System.Configuration.ClientSettingsSection, System, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089" allowExeDefinition="MachineToLocalUser" requirePermission="false" />
        </sectionGroup>
        <sectionGroup name="applicationSettings" type="System.Configuration.ApplicationSettingsGroup, System, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089" >
            <section name="Tailspin.Intranet.Admin.Properties.Settings" type="System.Configuration.ClientSettingsSection, System, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089" requirePermission="false" />
        </sectionGroup>
    </configSections>
    <connectionStrings>
        <add name="Tailspin.Intranet.Admin.Properties.Settings.IntranetDb"
            connectionString="Data Source=intranet-sql01;Initial Catalog=Intranet;Integrated Security=True"
            providerName="System.Data.SqlClient" />
    </connectionStrings>
    <startup>
        <supportedRuntime version="v4.0" sku=".NETFramework,Version=v4.8" />
    </startup>
    <userSettings>
        <Tailspin.Intranet.Admin.Properties.Settings>
            <setting name="ReportsFolder" serializeAs="String">
                <value>C:\\Reports</value>
            </setting>
            <setting name="ShowArchived" serializeAs="String">
                <value>False</value>
            </setting>
            <setting name="RecentServers" serializeAs="Xml">
                <value>
                    <ArrayOfString xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
                        xmlns:xsd="http://www.w3.org/2001/XMLSchema">
                        <string>intranet-sql01</string>
                        <string>intranet-sql02</string>
                    </ArrayOfString>
                </value>
            </setting>
        </Tailspin.Intranet.Admin.Properties.Settings>
    </userSettings>
    <applicationSettings>
        <Tailspin.Intranet.Admin.Properties.Settings>
            <setting name="PageSize" serializeAs="String">
                <value>50</value>
            </setting>
        </Tailspin.Intranet.Admin.Properties.Settings>
    </applicationSettings>
</configuration>
`,
  },
};

/** Files of this module listed in the demo workspaces (DEMO_FILES), by root. */
export const DEMO_RESOURCE_FILES: Record<string, string[]> = {
  [SHOP_ROOT]: [...Object.keys(DEMO_RESOURCE_CONTENTS[SHOP_ROOT])],
  [NETFX_ROOT]: Object.keys(DEMO_RESOURCE_CONTENTS[NETFX_ROOT]).filter(
    (p) => !p.endsWith('.csproj'),
  ),
};

/** `DependentUpon` of the demo projects, as the Rust parse reads them. */
export const DEMO_DEPENDENT: Record<string, DependentFile[]> = {
  [`${ADMIN}/Tailspin.Intranet.Admin.csproj`]: [
    { file: `${ADMIN}/MainWindow.xaml.cs`, parent: `${ADMIN}/MainWindow.xaml` },
    { file: `${ADMIN_RESOURCES}.Designer.cs`, parent: `${ADMIN_RESOURCES}.resx` },
    {
      file: `${ADMIN}/Properties/Settings.Designer.cs`,
      parent: `${ADMIN}/Properties/Settings.settings`,
    },
  ],
};

/** Base64 of the demo's binary files: the SVG banner as UTF-8. */
export function demoBase64(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

/** Generators of the demo: the designer files are "written" (their text says so). */
export function demoGenerated(path: string, kind: 'resx' | 'settings'): GeneratedFiles {
  const dir = path.split('/').slice(0, -1).join('/');
  const stem = path
    .split('/')
    .pop()!
    .replace(/\.(resx|settings)$/i, '');
  if (kind === 'resx' && /\.[a-z]{2}(-[A-Za-z]+)?\.resx$/i.test(path)) return { written: [] };
  const written = [`${dir}/${stem}.Designer.cs`];
  if (kind === 'settings') written.push(`${dir.split('/').slice(0, -1).join('/')}/App.config`);
  return { written };
}

/** Text of a "generated" designer file in the demo. */
export const DEMO_DESIGNER = (source: string) =>
  `// <auto-generated>\n//     Generated by the demo engine from ${source.split('/').pop()}: the desktop app\n//     writes the same file as Visual Studio's generator.\n// </auto-generated>\n`;
