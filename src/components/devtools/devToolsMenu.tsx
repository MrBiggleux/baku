// Developer toolbox entries of the explorer's file menu: "Select for compare" then "Compare with
// selected" (as VS Code), and the hashes of the file. Light: the toolbox itself is loaded when
// an entry is chosen.
import { ArrowLeftRight, Hash, SquareDashedMousePointer } from 'lucide-react';
import type { Translate } from '../../i18n';
import { backend } from '../../lib/backend';
import type { MenuItem } from '../../lib/contextMenu';
import { absolutePathOf } from '../../lib/fileActions';
import { useDevTools } from '../../store/devTools';
import { notify } from '../../store/toasts';
import { useWorkspace } from '../../store/workspace';

const ICON = 14;
const nameOf = (path: string) => path.split('/').pop() ?? path;
const rootOf = (tabId: string) =>
  useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.workspace?.root ?? '';

/** Opens the comparison of two files of a tab (relative paths). */
export async function compareFiles(tabId: string, left: string, right: string, t: Translate) {
  const root = rootOf(tabId);
  try {
    const [a, b] = await Promise.all([backend.readFile(root, left), backend.readFile(root, right)]);
    useDevTools.getState().show('compare', {
      left: { text: a.text, name: nameOf(left) },
      right: { text: b.text, name: nameOf(right) },
    });
  } catch (error) {
    notify.error(
      t('devtools.compare.loadFailed', { name: `${nameOf(left)}, ${nameOf(right)}` }),
      error,
    );
  }
}

export function devToolsMenuItems(tabId: string, path: string, t: Translate): MenuItem[] {
  const first = useDevTools.getState().compareFirst;
  const withFirst = first && first.tabId === tabId && first.path !== path ? first.path : null;
  return [
    {
      label: t('devtools.menu.selectForCompare'),
      icon: <SquareDashedMousePointer size={ICON} />,
      onClick: () => useDevTools.getState().selectForCompare(tabId, path),
    },
    withFirst && {
      label: t('devtools.menu.compareWith', { name: nameOf(withFirst) }),
      icon: <ArrowLeftRight size={ICON} />,
      onClick: () => void compareFiles(tabId, withFirst, path, t),
    },
    {
      label: t('devtools.menu.hash'),
      icon: <Hash size={ICON} />,
      onClick: () => useDevTools.getState().show('hash', { file: absolutePathOf(tabId, path) }),
    },
  ];
}
