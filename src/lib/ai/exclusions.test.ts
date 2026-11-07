import { describe, expect, it } from 'vitest';
import {
  aiExcluder,
  DEFAULT_AI_EXCLUSIONS,
  isAppSettings,
  redactSecretLine,
  redactSecretValues,
} from './exclusions';

describe('AI exclusions', () => {
  it('excludes environment files, user secrets, certificates and keys by default', () => {
    const excluded = aiExcluder(DEFAULT_AI_EXCLUSIONS);
    for (const path of [
      '.env',
      'web/.env.local',
      '@ui/.env.production',
      'src/Api/secrets.json',
      'certs/Dev.PFX',
      'keys/signing.key',
    ])
      expect(excluded(path), path).toBe(true);
    for (const path of ['src/Api/appsettings.json', 'src/environment.ts', 'docs/keys.md'])
      expect(excluded(path), path).toBe(false);
  });

  it('applies the user list in every root', () => {
    const excluded = aiExcluder(['infra/', '*.tfvars']);
    expect(excluded('infra/main.tf')).toBe(true);
    expect(excluded('@ops/prod.tfvars')).toBe(true);
    expect(excluded('src/infra.ts')).toBe(false);
  });

  it('masks the secret values of appsettings files by key name', () => {
    const text = `{
  // Local only
  "ConnectionStrings": {
    "Shop": "Server=db;User Id=sa;Password=Sup3r!",
    "Cache": "localhost:6379"
  },
  "Jwt": { "Issuer": "contoso", "SigningKey": "abc\\"def", "Lifetime": 30 },
  "Smtp": { "Host": "mail", "Port": 25, "Password": 1234, "UseTls": true },
  "ApiKeys": ["k1", "k2"],
  "Features": ["gift-wrap"],
  "ClientSecret": null
}`;
    const out = redactSecretValues('src/Api/appsettings.Production.json', text);
    expect(out).toContain('"Shop": "***"');
    expect(out).toContain('"Cache": "***"');
    expect(out).toContain('"Issuer": "contoso"');
    expect(out).toContain('"SigningKey": "***"');
    expect(out).toContain('"Lifetime": 30');
    expect(out).toContain('"Port": 25');
    expect(out).toContain('"Password": "***"');
    expect(out).toContain('"UseTls": true');
    expect(out).toContain('"ApiKeys": ["***", "***"]');
    expect(out).toContain('"Features": ["gift-wrap"]');
    expect(out).toContain('"ClientSecret": null');
    expect(out).toContain('// Local only');
    expect(out).not.toContain('Sup3r');
    // Same lines: line numbers of the tools stay right.
    expect(out.split('\n')).toHaveLength(text.split('\n').length);
    // Other files untouched.
    expect(redactSecretValues('src/config.json', text)).toBe(text);
  });

  it('masks the secrets of a search result line', () => {
    expect(isAppSettings('appsettings.json')).toBe(true);
    expect(isAppSettings('x/appsettings.Development.json')).toBe(true);
    expect(isAppSettings('x/myappsettings.json')).toBe(false);
    expect(redactSecretLine('appsettings.json', '"ApiKey": "s3cret",')).toBe('"ApiKey": "***",');
    expect(redactSecretLine('appsettings.json', '"Shop": "Server=db;Password=x"')).toBe(
      '"Shop": "***"',
    );
    expect(redactSecretLine('appsettings.json', '"Currency": "EUR"')).toBe('"Currency": "EUR"');
    expect(redactSecretLine('app.json', '"ApiKey": "s3cret"')).toBe('"ApiKey": "s3cret"');
  });
});

describe('secret files', () => {
  it('are excluded whatever the user list says', () => {
    const excluded = aiExcluder([]);
    for (const path of [
      '.npmrc',
      'web/.npmrc',
      'NuGet.Config',
      'certs/server.pem',
      'src/Functions/local.settings.json',
      'infra/prod.tfvars',
      '.git/config',
      '@ui/.yarnrc.yml',
    ])
      expect(excluded(path), path).toBe(true);
    expect(excluded('src/Program.cs')).toBe(false);
  });
});
