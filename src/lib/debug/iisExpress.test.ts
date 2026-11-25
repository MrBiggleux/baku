import { describe, expect, it } from 'vitest';
import { iisExpressSpec, iisUrlOf, webSiteUrlOf } from './iisExpress';
import { startupBlocker, startupOf, startupProjects } from './launch';
import type { Workspace } from '../types';

describe('IIS Express', () => {
  it('reads the address of a legacy web project', () => {
    expect(
      iisUrlOf(
        '<WebProjectProperties><UseIIS>True</UseIIS><DevelopmentServerPort>51234</DevelopmentServerPort><IISUrl>http://localhost:51234</IISUrl></WebProjectProperties>',
      ),
    ).toBe('http://localhost:51234/');
    expect(iisUrlOf('<DevelopmentServerPort>51000</DevelopmentServerPort>')).toBe(
      'http://localhost:51000/',
    );
    expect(iisUrlOf('<Project Sdk="Microsoft.NET.Sdk.Web" />')).toBe(null);
  });

  it('serves the project folder on its port', () => {
    expect(
      iisExpressSpec(
        'C:\\Program Files\\IIS Express\\iisexpress.exe',
        'C:\\src\\Web',
        'https://localhost:44321/',
      ),
    ).toEqual({
      program: 'C:\\Program Files\\IIS Express\\iisexpress.exe',
      args: ['/path:C:\\src\\Web', '/port:44321', '/clr:v4.0', '/systray:false'],
      cwd: 'C:\\src\\Web',
    });
  });

  it('finds the address of a web site in its solution', () => {
    const sln = `Project("{E24C65DC-7377-472B-9ABA-BC803B73C61A}") = "Orders", "Services\\Orders\\", "{1}"
	ProjectSection(WebsiteProperties) = preProject
		VWDPort = "51420"
	EndProjectSection
EndProject
Project("{E24C65DC-7377-472B-9ABA-BC803B73C61A}") = "Billing", "http://localhost/Billing", "{2}"
	ProjectSection(WebsiteProperties) = preProject
		SlnRelativePath = "Sites\\Billing\\"
		VWDPort = "51421"
	EndProjectSection
EndProject
`;
    expect(webSiteUrlOf(sln, 'Services/Orders/', 'Orders')).toBe('http://localhost:51420/');
    expect(webSiteUrlOf(sln, 'Sites/Billing/', 'Billing')).toBe('http://localhost:51421/');
    // No port in the solution: a stable one from its name.
    const fallback = webSiteUrlOf('', 'Reports/', 'Reports');
    expect(fallback).toMatch(/^http:\/\/localhost:8\d{3}\/$/);
    expect(webSiteUrlOf('', 'Reports/', 'Reports')).toBe(fallback);
  });

  it('starts a web site of the solution with IIS Express, on Windows', () => {
    const workspace = {
      kind: 'sln',
      name: 'Intranet',
      path: '/w/Intranet.sln',
      root: '/w',
      attached: [],
      solution: {
        configurations: [],
        nodes: [
          { type: 'project', name: 'Orders', path: 'Services/Orders/', kind: 'web-site' },
          { type: 'project', name: 'Remote', path: 'http://server/Remote', kind: 'web-site' },
        ],
      },
    } as unknown as Workspace;
    const projects = startupProjects(workspace);
    expect(projects).toEqual([{ path: 'Services/Orders/', name: 'Orders', kind: 'web-site' }]);
    expect(startupBlocker(projects[0], true)).toBe('iis-express');
    expect(startupBlocker(projects[0], false)).toBe('needs-windows');
    expect(startupOf(projects, 'Services/Orders/')?.kind).toBe('web-site');
  });
});
