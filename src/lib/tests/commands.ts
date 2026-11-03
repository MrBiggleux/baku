// Commands of the unit tests (issue #45), offered by the command palette: run all, the failed
// ones, the current file's, debug the current file's, cancel. They act on the active main tab.
import { Bug, FlaskConical, Play, RotateCcw, Square } from 'lucide-react';
import { createElement } from 'react';
import type { Translate } from '../../i18n';
import { registerCommands } from '../commands';
import { useCursorStatus } from '../../store/editors';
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
      id: 'tests.cancel',
      label: (t) => t('tests.commands.cancel'),
      group,
      icon: icon(Square),
      enabled: () => !!useTests.getState().tabs[activeId()]?.run,
      run: () => tests().cancel(activeId()),
    },
  );
}
