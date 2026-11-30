import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_WORKSPACES } from '../lib/backend/demoData';
import { backend } from '../lib/backend';
import { useBuild } from './build';
import { evaluableProjects, evaluationFor, useDotnet } from './dotnet';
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

  it('evaluates with the configuration chosen, and again when it changes', async () => {
    vi.useFakeTimers();
    await useWorkspace.getState().open(SHOP);
    const tab = useWorkspace.getState().tabs.find((t) => t.path === SHOP)!;
    const spy = vi.spyOn(backend, 'evaluateProjects');
    useDotnet.getState().evaluate(tab.id, tab.workspace!);
    await vi.advanceTimersByTimeAsync(5_000);
    // The whole solution configuration: the engine gives MSBuild its platform too.
    expect(spy.mock.calls.every((call) => call[3] === 'Debug|Any CPU')).toBe(true);
    expect(useDotnet.getState().tabs[tab.id].evaluatedWith).toBe('Debug|Any CPU');

    // Chosen in the toolbar: evaluated again with it (outputs in bin/Release).
    spy.mockClear();
    useBuild.getState().setConfiguration(tab.id, 'Release|Any CPU');
    expect(useDotnet.getState().tabs[tab.id].running).toBe(true);
    // Before the explorer's run ends, a start evaluates its project itself.
    const project = 'src/Contoso.Shop.Api/Contoso.Shop.Api.csproj';
    const pending = evaluationFor(tab.id, tab.workspace!, project, 'Release|Any CPU');
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await pending).evaluation?.path).toBe(project);
    expect(spy).toHaveBeenCalledWith(tab.id, SHOP, [project], 'Release|Any CPU');
    expect(useDotnet.getState().tabs[tab.id].evaluatedWith).toBe('Release|Any CPU');
    // Up to date with it, and its output known: nothing evaluated again.
    spy.mockClear();
    useDotnet.setState((st) => ({
      tabs: {
        ...st.tabs,
        [tab.id]: {
          ...st.tabs[tab.id],
          projects: {
            ...st.tabs[tab.id].projects,
            [project]: {
              ...st.tabs[tab.id].projects[project],
              targetPath: '/w/bin/Release/Api.dll',
            },
          },
        },
      },
    }));
    const known = await evaluationFor(tab.id, tab.workspace!, project, 'Release|Any CPU');
    expect(known.evaluation?.targetPath).toBe('/w/bin/Release/Api.dll');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    useWorkspace.getState().close(tab.id);
  });
});
