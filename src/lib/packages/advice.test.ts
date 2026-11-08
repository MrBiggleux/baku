import { describe, expect, it } from 'vitest';
import { npmAdvice, nugetAdvice } from './advice';

describe('version advice', () => {
  const serilog = {
    id: 'Serilog',
    versions: ['4.1.0-dev-02', '4.0.2', '4.0.1', '3.1.1', '3.1.0'],
    latestStable: '4.0.2',
    latest: '4.1.0-dev-02',
    states: [
      {
        version: '3.1.1',
        vulnerabilities: [{ severity: 1 }, { severity: 3, advisoryUrl: 'https://x' }],
      },
      {
        version: '3.1.0',
        vulnerabilities: [],
        deprecation: { reasons: ['Legacy'], alternateId: 'Serilog.Core' },
      },
    ],
  };

  it('advises NuGet versions', () => {
    expect(nugetAdvice(serilog, '3.1.1')).toEqual({
      resolved: '3.1.1',
      latestStable: '4.0.2',
      latestPrerelease: '4.1.0-dev-02',
      update: '4.0.2',
      vulnerabilities: [{ severity: 'critical', url: 'https://x' }, { severity: 'moderate' }],
      unknown: false,
    });
    expect(nugetAdvice(serilog, '3.1.0')).toMatchObject({
      deprecated: 'Legacy',
      alternate: 'Serilog.Core',
    });
    expect(nugetAdvice(serilog, '4.0.2').update).toBeUndefined();
    // A prerelease written: compared with the prereleases too.
    expect(
      nugetAdvice(
        { ...serilog, versions: ['4.1.0-dev-03', ...serilog.versions], latest: '4.1.0-dev-03' },
        '4.1.0-dev-02',
      ).update,
    ).toBe('4.1.0-dev-03');
    expect(nugetAdvice(serilog, '9.9.9').unknown).toBe(true);
    // A property or a range: no advice on it.
    const property = nugetAdvice(serilog, '$(SerilogVersion)');
    expect(property.update).toBeUndefined();
    expect(property).toMatchObject({ resolved: null, unknown: false, latestStable: '4.0.2' });
  });

  it('advises npm ranges', () => {
    const rxjs = {
      name: 'rxjs',
      versions: ['7.8.0', '7.8.1', '8.0.0-beta.1', '8.0.0'],
      distTags: { latest: '8.0.0', next: '8.1.0-rc.1' },
      deprecated: { '7.8.0': 'Use 7.8.1' },
      registry: 'https://registry.npmjs.org',
    };
    expect(
      npmAdvice(rxjs, '~7.8.0', [
        { title: 'ReDoS', severity: 'high', vulnerableVersions: '<7.8.2' },
      ]),
    ).toEqual({
      resolved: '7.8.1',
      latestStable: '8.0.0',
      latestPrerelease: '8.1.0-rc.1',
      update: '~8.0.0',
      vulnerabilities: [{ severity: 'high', title: 'ReDoS' }],
      unknown: false,
    });
    expect(npmAdvice(rxjs, '7.8.0')).toMatchObject({
      resolved: '7.8.0',
      deprecated: 'Use 7.8.1',
      update: '8.0.0',
    });
    expect(npmAdvice(rxjs, '^8.0.0').update).toBeUndefined();
    const future = npmAdvice(rxjs, '^9.0.0');
    expect(future).toMatchObject({ resolved: null, unknown: true });
    expect(future.update).toBeUndefined();
    expect(npmAdvice(rxjs, '^7.9.0')).toMatchObject({ unknown: true, update: '^8.0.0' });
    expect(npmAdvice(rxjs, 'workspace:*')).toMatchObject({ resolved: null, unknown: false });
  });
});
