// Commands of the unit tests (issue #45), offered by the command palette: run all, the failed
// ones, the current file's, debug the current file's, cancel; with coverage (issue #77): run
// all or the current file's, show or hide the coverage in the editor, show the Coverage panel.
// They act on the active main tab.
import { Bug, ChartPie, Eye, FlaskConical, Play, RotateCcw, Square } from 'lucide-react';
import { createElement } from 'react';
import type { Translate } from '../../i18n';
import { registerCommands } from '../commands';
import { useCoverage } from '../../store/coverage';
import { useCursorStatus } from '../../store/editors';
import { useLayout } from '../../store/layout';
import { useTests } from '../../store/tests';
import { useWorkspace } from '../../store/workspace';

const icon = (component: typeof Play) => createElement(component, { size: 15 });
const group = (t: Translate) => t('tests.commands.group');
const activeId = () => useWorkspace.getState().activeId;
const hasWorkspace = () => {
  const { tabs, activeId } = useWorkspace.getState();
  return !!tabs.find((tab) => tab.id === activeId)?.workspace;
};
const idle = () => hasWorkspace() && !useTests.getState().tabs[activeId()]?.run;
/** Location of the file of the active editor in the active tab. */
const currentFile = () => {
  const cursor = useCursorStatus.getState().status;
  return cursor?.tabId === activeId() ? cursor.path : null;
};

/** Registers the test commands; returns the function that unregisters them. */
export function registerTestCommands(): () => void {
  const tests = () => useTests.getState();
  return registerCommands(
    {
      id: 'tests.runAll',
      label: (t) => t('tests.commands.runAll'),
      group,
      icon: icon(FlaskConical),
      enabled: idle,
      run: async () => {
        await tests().load(activeId());
        await tests().runAll(activeId());
      },
    },
    {
      id: 'tests.runFailed',
      label: (t) => t('tests.commands.runFailed'),
      group,
      icon: icon(RotateCcw),
      enabled: idle,
      run: () => tests().runFailed(activeId()),
    },
    {
      id: 'tests.runFile',
      label: (t) => t('tests.commands.runFile'),
      group,
      icon: icon(Play),
      enabled: () => idle() && !!currentFile(),
      run: () => tests().runFile(activeId(), currentFile() ?? ''),
    },
    {
      id: 'tests.debugFile',
      label: (t) => t('tests.commands.debugFile'),
      group,
      icon: icon(Bug),
      enabled: () => idle() && !!currentFile(),
      run: () => tests().runFile(activeId(), currentFile() ?? '', true),
    },
    {
      id: 'tests.runAllCoverage',
      label: (t) => t('coverage.commands.runAll'),
      group,
      icon: icon(ChartPie),
      enabled: idle,
      run: async () => {
        await tests().load(activeId());
        await tests().runAll(activeId(), { coverage: true });
      },
    },
    {
      id: 'tests.coverFile',
      label: (t) => t('coverage.commands.runFile'),
      group,
      icon: icon(ChartPie),
      enabled: () => idle() && !!currentFile(),
      run: () => tests().runFile(activeId(), currentFile() ?? '', false, true),
    },
    {
      id: 'coverage.toggleEditor',
      label: (t) => t('coverage.commands.toggleEditor'),
      group,
      icon: icon(Eye),
      enabled: () => !!useCoverage.getState().tabs[activeId()]?.projects.length,
      run: () => {
        const tab = useCoverage.getState().tabs[activeId()];
        if (tab) useCoverage.getState().setShow(activeId(), !tab.show);
      },
    },
    {
      id: 'coverage.show',
      label: (t) => t('coverage.commands.showPanel'),
      group,
      icon: icon(ChartPie),
      enabled: hasWorkspace,
      run: () => useLayout.getState().show('coverage'),
    },
    {
      id: 'tests.cancel',
      label: (t) => t('tests.commands.cancel'),
      group,
      icon: icon(Square),
      enabled: () => !!useTests.getState().tabs[activeId()]?.run,
      run: () => tests().cancel(activeId()),
    },
  );
}
