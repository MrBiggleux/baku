import { describe, expect, it } from 'vitest';
import {
  certificateArgs,
  certificateOffer,
  configuresCertificate,
  needsDevCertificate,
} from './devCertificate';

describe('HTTPS development certificate', () => {
  it('is needed by an https address', () => {
    expect(
      needsDevCertificate({ ASPNETCORE_URLS: 'https://localhost:7043;http://localhost:5043' }),
    ).toBe(true);
    expect(needsDevCertificate({ ASPNETCORE_URLS: 'http://localhost:1;https://*:2' })).toBe(true);
    expect(needsDevCertificate({ DOTNET_URLS: 'https://localhost:7043' })).toBe(true);
    expect(needsDevCertificate({ ASPNETCORE_HTTPS_PORTS: '7043' })).toBe(true);
    expect(needsDevCertificate({ ASPNETCORE_URLS: 'http://localhost:5043' })).toBe(false);
    expect(needsDevCertificate({})).toBe(false);
  });

  it('is not needed by an application with its own', () => {
    const urls = { ASPNETCORE_URLS: 'https://localhost:7043' };
    expect(
      needsDevCertificate({ ...urls, ASPNETCORE_Kestrel__Certificates__Default__Path: 'a.pfx' }),
    ).toBe(false);
    expect(
      needsDevCertificate({ ...urls, Kestrel__Endpoints__Web__Certificate__Path: 'a.pfx' }),
    ).toBe(false);
    expect(configuresCertificate('{ "Kestrel": { "Certificates": { "Default": {} } } }')).toBe(
      true,
    );
    expect(configuresCertificate('{ "Kestrel": { "Limits": {} } }')).toBe(false);
  });

  it('is created, or trusted where the system can', () => {
    expect(certificateOffer('missing', 'macos')).toBe('create');
    expect(certificateOffer('missing', 'linux')).toBe('create');
    expect(certificateOffer('untrusted', 'macos')).toBe('trust');
    expect(certificateOffer('untrusted', 'linux')).toBeNull();
    expect(certificateOffer('trusted', 'windows')).toBeNull();
    expect(certificateOffer('unknown', 'windows')).toBeNull();
    expect(certificateArgs('macos')).toEqual(['dev-certs', 'https', '--trust']);
    expect(certificateArgs('linux')).toEqual(['dev-certs', 'https']);
  });
});
