import { describe, expect, it } from 'vitest';
import { iisExpressSpec, iisUrlOf } from './iisExpress';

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
});
