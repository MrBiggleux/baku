// Entries of the explorer's file menu: "Select for compare" then "Compare with selected" (as
// VS Code: a comparison tab of the editor area), and the hashes of the file (developer toolbox).
// Light: the toolbox itself is loaded when an entry is chosen.
import { ArrowLeftRight, Hash, SquareDashedMousePointer } from 'lucide-react';
import type { Translate } from '../../i18n';
import { comparePath } from '../../lib/compare/documents';
import type { MenuItem } from '../../lib/contextMenu';
import { absolutePathOf } from '../../lib/fileActions';
import { useDevTools } from '../../store/devTools';
import { useEditors } from '../../store/editors';

const ICON = 14;
const nameOf = (path: string) => path.split('/').pop() ?? path;

/**
 * Opens the comparison of two files of a tab (locations) as a tab of the editor area, beside the
 * other files (lib/compare/documents.ts): live, the open ones editable there.
 */
export function compareFiles(tabId: string, left: string, right: string) {
  useEditors.getState().open(tabId, comparePath(left, right), { pin: true, focus: true });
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
      onClick: () => compareFiles(tabId, withFirst, path),
    },
    {
      label: t('devtools.menu.hash'),
      icon: <Hash size={ICON} />,
      onClick: () => useDevTools.getState().show('hash', { file: absolutePathOf(tabId, path) }),
    },
  ];
}
