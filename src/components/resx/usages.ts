// "Find usages" of a `.resx` key (issue #62): the language server's references of the property
// generated for it in the `Designer.cs` (opened at the property, then the references peek).
import { t } from '../../i18n';
import { backend } from '../../lib/backend';
import { onDisk } from '../../lib/locations';
import { recordNavigation } from '../../store/navigationHistory';
import { useEditors } from '../../store/editors';
import { notify } from '../../store/toasts';

/** Property of a key in a generated file: line and column (1-based), or null. */
export function propertyPlace(text: string, name: string): { line: number; column: number } | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`static\\s+[\\w.:<>\\[\\]]+\\s+(${escaped})\\s*\\{`).exec(text);
  if (!match) return null;
  const at = match.index + match[0].lastIndexOf(match[1]);
  const before = text.slice(0, at);
  const line = before.split('\n').length;
  return { line, column: at - before.lastIndexOf('\n') };
}

export async function findUsages(tabId: string, root: string, neutral: string, name: string) {
  const stem = neutral.replace(/\.resx$/i, '');
  for (const designer of [`${stem}.Designer.cs`, `${stem}.designer.cs`]) {
    let text: string;
    try {
      text = (await backend.readFile(...onDisk(root, designer))).text;
    } catch {
      continue;
    }
    const place = propertyPlace(text, name.replace(/[^\w]/g, '_'));
    if (!place) break;
    recordNavigation(tabId);
    useEditors.getState().open(tabId, designer, {
      pin: true,
      focus: true,
      at: { ...place, length: name.length, references: true },
    });
    return;
  }
  notify.error(t('resx.noDesigner', { name }));
}
