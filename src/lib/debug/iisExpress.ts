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
