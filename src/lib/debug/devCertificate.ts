// The HTTPS development certificate of ASP.NET Core (`dotnet dev-certs https`): when a launch
// needs it, and what to ask the user. Pure functions, tested in devCertificate.test.ts; the
// question itself is in store/devCertificate.ts.
import type { DevCertificate } from '../types';
import type { Platform } from '../prerequisites';

/**
 * Whether a program started with these variables listens on HTTPS with the development
 * certificate: an `https` address, and no certificate of its own given to Kestrel.
 */
export function needsDevCertificate(env: Readonly<Record<string, string>>): boolean {
  // Names of environment variables are not case-sensitive on Windows, nor in .NET's configuration.
  const values = new Map(Object.entries(env).map(([name, value]) => [name.toUpperCase(), value]));
  const own = [...values.keys()].some((name) =>
    /^(ASPNETCORE_|DOTNET_)?KESTREL__(CERTIFICATES__DEFAULT|ENDPOINTS__.+__CERTIFICATE)__/.test(
      name,
    ),
  );
  if (own) return false;
  const of = (name: string) => values.get(`ASPNETCORE_${name}`) ?? values.get(`DOTNET_${name}`);
  return /(^|;)\s*https:/i.test(of('URLS') ?? '') || !!of('HTTPS_PORTS')?.trim();
}

/** Whether an `appsettings*.json` gives Kestrel a certificate (comments allowed, not parsed). */
export const configuresCertificate = (settings: string) =>
  /"Kestrel"\s*:/i.test(settings) && /"Certificates?"\s*:/i.test(settings);

/**
 * What to propose: `create` (the application would not start) or `trust` (it starts, the browser
 * warns); `null` for nothing. Linux has no store that every browser reads: trusting there is
 * left to the user.
 */
export function certificateOffer(
  state: DevCertificate,
  platform: Platform,
): 'create' | 'trust' | null {
  if (state === 'missing') return 'create';
  return state === 'untrusted' && platform !== 'linux' ? 'trust' : null;
}

/** Arguments of `dotnet` that create the certificate and, where the system can, trust it. */
export const certificateArgs = (platform: Platform) =>
  platform === 'linux' ? ['dev-certs', 'https'] : ['dev-certs', 'https', '--trust'];
