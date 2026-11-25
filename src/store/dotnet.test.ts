import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_WORKSPACES } from '../lib/backend/demoData';
import { evaluableProjects, useDotnet } from './dotnet';
import { useWorkspace } from './workspace';

const SHOP = '/demo/contoso-shop/Contoso.Shop.sln';

describe('.NET of the main tabs', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists the projects MSBuild evaluates, in solution order', () => {
    expect(evaluableProjects(DEMO_WORKSPACES[0].solution.nodes)).toEqual([
      'src/Contoso.Shop.Api/Contoso.Shop.Api.csproj',
      'src/Contoso.Shop.Domain/Contoso.Shop.Domain.csproj',
      'src/Contoso.Shop.Infrastructure/Contoso.Shop.Infrastructure.csproj',
      'src/Contoso.Shop.AppHost/Contoso.Shop.AppHost.csproj',
      'tests/Contoso.Shop.Tests/Contoso.Shop.Tests.csproj',
    ]);
  });

  it('evaluates a workspace once after a delay, then forgets the tab when it closes', async () => {
    vi.useFakeTimers();
    await useWorkspace.getState().open(SHOP);
    const tab = useWorkspace.getState().tabs.find((t) => t.path === SHOP)!;
    const { evaluate, loadStatus } = useDotnet.getState();
    loadStatus(tab.id);
    evaluate(tab.id, tab.workspace!);
    expect(useDotnet.getState().tabs[tab.id]).toMatchObject({ running: true, workspacePath: SHOP });
    // Asked twice: still one run.
    evaluate(tab.id, tab.workspace!);
    await vi.advanceTimersByTimeAsync(5_000);
    const state = useDotnet.getState().tabs[tab.id];
    expect(state.running).toBe(false);
    expect(state.error).toBeNull();
    expect(Object.keys(state.projects)).toHaveLength(5);
    expect(state.projects['src/Contoso.Shop.Api/Contoso.Shop.Api.csproj'].targetFrameworks).toEqual(
      ['net9.0', 'net8.0'],
    );
    // The host now runs: the status shows MSBuild.
    expect(state.status?.msbuild?.version).toMatch(/^\d+\.\d+/);

    useWorkspace.getState().close(tab.id);
    expect(useDotnet.getState().tabs[tab.id]).toBeUndefined();
  });
});
