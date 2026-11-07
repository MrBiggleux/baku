import { describe, expect, it } from 'vitest';
import {
  camelOf,
  registrationsIn,
  resolveSymbol,
  scriptTarget,
  templateCandidates,
  templateTarget,
} from './angularjs';

const at = (text: string, marker = '|') =>
  [text.replace(marker, ''), text.indexOf(marker)] as const;

describe('AngularJS navigation', () => {
  const index = [
    ...registrationsIn(
      "app.controller('ReportsCtrl', ReportsCtrl);",
      'app/reports.controller.js',
      3,
    ),
    ...registrationsIn(
      "angular.module('app').component('reportList', {",
      'app/report-list.component.js',
      1,
    ),
    ...registrationsIn(".factory('reportService', fn).filter('money', fn)", 'app/services.js', 8),
  ];

  it('reads the registrations of a line', () => {
    expect(index.map((s) => [s.kind, s.name, s.line, s.column])).toEqual([
      ['controller', 'ReportsCtrl', 3, 17],
      ['component', 'reportList', 1, 34],
      ['factory', 'reportService', 8, 11],
      ['filter', 'money', 8, 39],
    ]);
    expect(camelOf('data-report-list')).toBe('reportList');
  });

  it('finds what a template designates', () => {
    const controller = templateTarget(...at('<div ng-controller="Reports|Ctrl as vm">'));
    expect(controller).toEqual({ kind: 'symbol', names: ['ReportsCtrl'], kinds: ['controller'] });
    expect(resolveSymbol(index, controller as never)[0].path).toBe('app/reports.controller.js');
    expect(templateTarget(...at('<report-l|ist items="vm.items"></report-list>'))).toMatchObject({
      names: ['reportList'],
      kinds: ['component', 'directive'],
    });
    expect(templateTarget(...at('<td>{{ r.total | mon§ey }}</td>', '§'))).toMatchObject({
      names: ['money'],
      kinds: ['filter'],
    });
    expect(templateTarget(...at('<div ng-include="\'parts/foo|ter.html\'"></div>'))).toEqual({
      kind: 'template',
      url: 'parts/footer.html',
    });
    expect(templateTarget(...at('<di|v class="x">'))).toBe(null);
  });

  it('finds what a script designates', () => {
    expect(scriptTarget(...at("  templateUrl: 'app/reports/rep|orts.html',"))).toEqual({
      kind: 'template',
      url: 'app/reports/reports.html',
    });
    expect(scriptTarget(...at("  controller: 'Reports|Ctrl as vm',"))).toMatchObject({
      names: ['ReportsCtrl'],
      kinds: ['controller'],
    });
    const service = scriptTarget(...at('function ReportsCtrl($http, report|Service) {'));
    expect(resolveSymbol(index, service as never)[0].name).toBe('reportService');
  });

  it('lists the places of a template', () => {
    expect(templateCandidates('reports.html', 'Scripts/app/reports/reports.controller.js')).toEqual(
      ['Scripts/app/reports/reports.html', 'reports.html'],
    );
    expect(templateCandidates('~/Scripts/app/x.html', 'Scripts/app/a.js')).toEqual([
      'Scripts/app/Scripts/app/x.html',
      'Scripts/app/x.html',
    ]);
  });
});
