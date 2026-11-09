// Legacy ASP.NET applications (MVC 5, Web Forms, Web API 2) run under IIS Express, as Visual
// Studio's Ctrl+F5 does (audit B2): `iisexpress.exe /path:<project folder> /port:<port>`, the
// address of the project file's `IISUrl` (WebProjectProperties). Pure and tested.
import type { ProcessSpec } from '../types';

/** The project's IIS Express address (`http://localhost:51234/`), `null` without one. */
export function iisUrlOf(projectText: string): string | null {
  const url = /<IISUrl>\s*(https?:\/\/[^<\s]+)\s*<\/IISUrl>/i.exec(projectText)?.[1];
  if (url) return url.endsWith('/') ? url : `${url}/`;
  const port = /<DevelopmentServerPort>\s*(\d+)\s*<\/DevelopmentServerPort>/i.exec(
    projectText,
  )?.[1];
  return port && port !== '0' ? `http://localhost:${port}/` : null;
}

/**
 * Address of a Visual Studio "Web Site" (`Site/`): the `VWDPort` of its `WebsiteProperties` in
 * the solution, else a port of 8000–8999 from its name (stable from one run to the next).
 */
export function webSiteUrlOf(solutionText: string, sitePath: string, name: string): string {
  const folder = sitePath.replace(/\/+$/, '').replace(/\//g, '\\').toLowerCase();
  for (const block of solutionText.split(/^\s*EndProject\s*$/m)) {
    const header =
      /Project\("\{E24C65DC-7377-472B-9ABA-BC803B73C61A\}"\)\s*=\s*"([^"]*)",\s*"([^"]*)"/i.exec(
        block,
      );
    if (!header) continue;
    const written = header[2].replace(/[\\/]+$/, '').toLowerCase();
    const relative = /SlnRelativePath\s*=\s*"([^"]*)"/i.exec(block)?.[1];
    const matches =
      written === folder ||
      relative?.replace(/[\\/]+$/, '').toLowerCase() === folder ||
      header[1] === name;
    if (!matches) continue;
    const port = /VWDPort\s*=\s*"(\d+)"/i.exec(block)?.[1];
    if (port) return `http://localhost:${port}/`;
  }
  const hash = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1000, 7);
  return `http://localhost:${8000 + hash}/`;
}

/**
 * IIS Express serving a project folder. An HTTPS address keeps its port (IIS Express's
 * development certificate covers 44300–44399), others serve over HTTP.
 */
export function iisExpressSpec(executable: string, folder: string, url: string): ProcessSpec {
  const port = new URL(url).port || (url.startsWith('https') ? '443' : '80');
  return {
    program: executable,
    args: [`/path:${folder}`, `/port:${port}`, '/clr:v4.0', '/systray:false'],
    cwd: folder,
  };
}
