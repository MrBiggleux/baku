import { describe, expect, it } from 'vitest';
import type { OutputEntry, ProcessInfo } from '../types';
import { isAppHost, parseAppModel, projectOfResource, startOrder } from './appModel';
import { appHostRun, isAppHostOutput, processesOf } from './runtime';

const APP_HOST = `
var builder = DistributedApplication.CreateBuilder(args);

// Shared cache.
var cache = builder.AddRedis("cache");
var sql = builder.AddSqlServer("sql")
    .WithLifetime(ContainerLifetime.Persistent)
    .WithDataVolume();
var db = sql.AddDatabase("shopdb");
var password = builder.AddParameter("smtp-password", secret: true);

var api = builder.AddProject<Projects.Contoso_Shop_Api>("api")
    .WithReference(db)
    .WaitFor(db)
    .WithReference(cache)
    .WithEnvironment(context =>
    {
        context.EnvironmentVariables["MODE"] = "demo";
    })
    .WithReplicas(2);

builder.AddNpmApp("web", "../shop-web", "start")
    .WithReference(api)
    .WaitFor(api)
    .WithHttpEndpoint(port: 4200, env: "PORT")
    .WithExternalHttpEndpoints();

/* builder.AddProject<Projects.Old>("old"); */
builder.AddContainer("mail", "maildev/maildev", "2.1.0").WithReference(password);
builder.AddProject("worker", @"..\\Contoso.Shop.Worker\\Contoso.Shop.Worker.csproj");

builder.Build().Run();
`;

describe('Aspire app model', () => {
  it('recognises an AppHost project', () => {
    expect(isAppHost('<Project Sdk="Aspire.AppHost.Sdk/9.5.1">')).toBe(true);
    expect(
      isAppHost(
        '<Sdk Name="Aspire.AppHost.Sdk" Version="9.0.0" /><IsAspireHost>true</IsAspireHost>',
      ),
    ).toBe(true);
    expect(isAppHost('<Project Sdk="Microsoft.NET.Sdk.Web">')).toBe(false);
  });

  it('reads the resources and their links', () => {
    const { resources } = parseAppModel(APP_HOST);
    expect(resources.map((r) => [r.name, r.kind])).toEqual([
      ['cache', 'service'],
      ['sql', 'service'],
      ['shopdb', 'database'],
      ['smtp-password', 'parameter'],
      ['api', 'project'],
      ['web', 'node'],
      ['mail', 'container'],
      ['worker', 'project'],
    ]);
    const byName = Object.fromEntries(resources.map((r) => [r.name, r]));
    expect(byName.cache.tech).toBe('Redis');
    expect(byName.sql).toMatchObject({ persistent: true, options: ['WithDataVolume'], line: 6 });
    expect(byName.shopdb).toMatchObject({ parent: 'sql', tech: 'Database' });
    expect(byName.api).toMatchObject({
      projectType: 'Contoso_Shop_Api',
      references: ['shopdb', 'cache'],
      waitsFor: ['shopdb'],
      replicas: 2,
      options: ['WithEnvironment'],
    });
    expect(byName.web).toMatchObject({
      folder: '../shop-web',
      references: ['api'],
      ports: [4200],
      external: true,
    });
    expect(byName.mail).toMatchObject({
      image: 'maildev/maildev:2.1.0',
      references: ['smtp-password'],
    });
    expect(byName.worker.projectPath).toBe('../Contoso.Shop.Worker/Contoso.Shop.Worker.csproj');
  });

  it('finds the solution projects and the start order', () => {
    const { resources } = parseAppModel(APP_HOST);
    const projects = [
      { name: 'Contoso.Shop.Api', path: 'src/Contoso.Shop.Api/Contoso.Shop.Api.csproj' },
      { name: 'Contoso.Shop.Worker', path: 'src/Contoso.Shop.Worker/Contoso.Shop.Worker.csproj' },
    ];
    const of = (name: string) =>
      projectOfResource(
        resources.find((r) => r.name === name)!,
        'src/Contoso.Shop.AppHost',
        projects,
      );
    expect(of('api')).toBe('src/Contoso.Shop.Api/Contoso.Shop.Api.csproj');
    expect(of('worker')).toBe('src/Contoso.Shop.Worker/Contoso.Shop.Worker.csproj');
    expect(of('cache')).toBe(null);
    const order = startOrder(resources).map((r) => r.name);
    expect(order.indexOf('shopdb')).toBeLessThan(order.indexOf('api'));
    expect(order.indexOf('sql')).toBeLessThan(order.indexOf('shopdb'));
    expect(order.indexOf('api')).toBeLessThan(order.indexOf('web'));
  });
});

const line = (text: string, extra: Partial<OutputEntry> = {}): OutputEntry => ({ text, ...extra });

describe('Aspire at run time', () => {
  const output = [
    line('info: Aspire.Hosting.DistributedApplication[0]'),
    line('      Aspire version: 9.5.1+0d1b1e3e'),
    line('info: Aspire.Hosting.DistributedApplication[0]'),
    line('      Distributed application starting.'),
    line('      Now listening on: https://localhost:17037'),
    line('      Login to the dashboard at https://localhost:17037/login?t=4f2c9a'),
    line('      Distributed application started. Press Ctrl+C to shut down.'),
  ];

  it('reads the version, the dashboard and the phase', () => {
    expect(isAppHostOutput(output)).toBe(true);
    expect(isAppHostOutput([line('Now listening on: http://localhost:5000')])).toBe(false);
    expect(appHostRun(output, true)).toEqual({
      phase: 'started',
      version: '9.5.1+0d1b1e3e',
      dashboard: 'https://localhost:17037/login?t=4f2c9a',
      noContainerRuntime: false,
    });
    expect(appHostRun(output.slice(0, 5), true)).toMatchObject({
      phase: 'starting',
      dashboard: 'https://localhost:17037',
    });
    expect(appHostRun(output, false).phase).toBe('stopped');
    expect(
      appHostRun(
        [
          ...output,
          line("fail: Container runtime 'docker' could not be found.", { level: 'ERROR' }),
        ],
        true,
      ).noContainerRuntime,
    ).toBe(true);
  });

  it('finds the processes of a project resource', () => {
    const process = (pid: number, name: string, commandLine: string, mine = true): ProcessInfo => ({
      pid,
      name,
      commandLine,
      title: '',
      user: 'me',
      mine,
      session: '1',
      kind: 'dotnet',
    });
    const found = processesOf('Contoso.Shop.Api', [
      process(10, 'Contoso.Shop.Api', '/w/bin/Contoso.Shop.Api'),
      process(12, 'dotnet', 'dotnet /w/bin/Debug/net9.0/Contoso.Shop.Api.dll --urls http://x'),
      process(14, 'dotnet', 'dotnet /w/bin/Contoso.Shop.Api.Tests.dll'),
      process(16, 'Contoso.Shop.Api.exe', 'C:\\w\\Contoso.Shop.Api.exe', false),
    ]);
    expect(found.map((p) => p.pid)).toEqual([12, 10]);
  });
});
