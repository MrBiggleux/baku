import { describe, expect, it } from 'vitest';
import {
  copyProfile,
  environmentRow,
  launchProblems,
  newProfile,
  parseLaunchSettings,
  serializeLaunchSettings,
  uniqueName,
} from './launchSettings';

const FILE = `{
  "$schema": "https://json.schemastore.org/launchsettings.json",
  // Visual Studio accepts comments.
  "profiles": {
    "https": {
      "commandName": "Project",
      "dotnetRunMessages": true,
      "launchBrowser": true,
      "launchUrl": "swagger",
      "applicationUrl": "https://localhost:7043;http://localhost:5043",
      "environmentVariables": {
        "ASPNETCORE_ENVIRONMENT": "Development"
      }
    },
    "IIS Express": {
      "commandName": "IISExpress",
      "launchBrowser": false
    }
  },
  "iisSettings": {
    "windowsAuthentication": false,
    "anonymousAuthentication": true,
    "iisExpress": {
      "applicationUrl": "http://localhost:51843",
      "sslPort": 44372
    }
  }
}`;

describe('launch settings', () => {
  it('reads the profiles and IIS Express settings', () => {
    const draft = parseLaunchSettings(FILE);
    expect(draft.profiles.map((p) => p.name)).toEqual(['https', 'IIS Express']);
    const [https] = draft.profiles;
    expect(https.commandName).toBe('Project');
    expect(https.launchBrowser).toBe(true);
    expect(https.environment.map((r) => [r.name, r.value])).toEqual([
      ['ASPNETCORE_ENVIRONMENT', 'Development'],
    ]);
    expect(draft.iis).toEqual({
      applicationUrl: 'http://localhost:51843',
      sslPort: '44372',
      anonymousAuthentication: true,
      windowsAuthentication: false,
    });
    expect(() => parseLaunchSettings('[1]')).toThrow();
    expect(() => parseLaunchSettings('{ "profiles": ')).toThrow();
  });

  it('writes back in the file order, keeping what it does not edit', () => {
    const draft = parseLaunchSettings(FILE.replace(/\n/g, '\r\n'));
    const [https, iis] = draft.profiles;
    https.name = 'Api';
    https.commandLineArgs = '--seed demo';
    https.launchUrl = '';
    https.environment.push({ ...environmentRow(), name: 'Feature__Beta', value: 'on' });
    iis.launchBrowser = true;
    draft.iis.sslPort = '44300';
    const text = serializeLaunchSettings(draft);
    expect(text.includes('\r\n')).toBe(true);
    const json = JSON.parse(text);
    expect(Object.keys(json)).toEqual(['$schema', 'profiles', 'iisSettings']);
    expect(Object.keys(json.profiles)).toEqual(['Api', 'IIS Express']);
    expect(json.profiles.Api).toEqual({
      commandName: 'Project',
      dotnetRunMessages: true,
      launchBrowser: true,
      applicationUrl: 'https://localhost:7043;http://localhost:5043',
      environmentVariables: { ASPNETCORE_ENVIRONMENT: 'Development', Feature__Beta: 'on' },
      commandLineArgs: '--seed demo',
    });
    expect(Object.keys(json.profiles.Api).slice(0, 2)).toEqual([
      'commandName',
      'dotnetRunMessages',
    ]);
    expect(json.profiles['IIS Express'].launchBrowser).toBe(true);
    expect(json.iisSettings.iisExpress).toEqual({
      applicationUrl: 'http://localhost:51843',
      sslPort: 44300,
    });
    // Read again unchanged: the same text.
    expect(serializeLaunchSettings(parseLaunchSettings(text))).toBe(text);
  });

  it('creates the file for a project without one', () => {
    const draft = parseLaunchSettings(null);
    expect(serializeLaunchSettings(draft)).toBe(
      '{\n  "$schema": "https://json.schemastore.org/launchsettings.json",\n  "profiles": {}\n}\n',
    );
    const name = uniqueName(
      'Profile',
      draft.profiles.map((p) => p.name),
    );
    draft.profiles.push(newProfile(name, 'Executable'));
    draft.profiles[0].executablePath = 'C:\\Tools\\host.exe';
    expect(JSON.parse(serializeLaunchSettings(draft)).profiles).toEqual({
      Profile: { commandName: 'Executable', executablePath: 'C:\\Tools\\host.exe' },
    });
  });

  it('copies profiles and reports names and ports to fix', () => {
    const draft = parseLaunchSettings(FILE);
    expect(uniqueName('https', ['https', 'HTTPS 2'])).toBe('https 3');
    const copy = copyProfile(draft.profiles[0], 'https');
    expect(copy.id).not.toBe(draft.profiles[0].id);
    expect(copy.environment[0].id).not.toBe(draft.profiles[0].environment[0].id);
    draft.profiles.push(copy);
    copy.environment.push({ ...environmentRow(), name: 'aspnetcore_environment', value: 'x' });
    draft.profiles[1].name = ' ';
    draft.iis.sslPort = '70000';
    expect(launchProblems(draft).map((p) => p.kind)).toEqual([
      'profile-empty',
      'profile-duplicate',
      'variable-duplicate',
      'ssl-port',
    ]);
  });
});
