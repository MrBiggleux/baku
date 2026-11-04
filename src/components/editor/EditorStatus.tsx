import { useT } from '../../i18n';
import { useCursorStatus, useEditors } from '../../store/editors';
import { useLanguagePicker } from '../../store/languageOverrides';
import { TextFormatStatus } from './TextFormatStatus';

/**
 * Status bar items of the active editor: cursor position, selection, indentation, encoding, line
 * ends (issue #63) and language. Only this component follows the cursor (its own store), so
 * moving the cursor re-renders nothing else.
 */
export function EditorStatus({ tabId }: { tabId: string }) {
  const t = useT();
  const status = useCursorStatus((s) => s.status);
  const active = useEditors((s) => s.tabs[tabId]?.active ?? null);
  if (!status || status.tabId !== tabId || status.path !== active) return null;
  return (
    <>
      <span className="status-item">
        {t('editor.status.position', { line: status.line, column: status.column })}
        {status.selected > 0 && ` ${t('editor.status.selection', { count: status.selected })}`}
      </span>
      {status.readOnly && <span className="status-item">{t('editor.status.readOnly')}</span>}
      <TextFormatStatus tabId={tabId} active={active} />
      {/* The language mode of the file, chosen here (issue #71). */}
      <button
        type="button"
        className="status-item status-button"
        data-tip={t('groups.language.change')}
        aria-label={t('groups.language.button', {
          name: status.language || t('editor.status.plainText'),
        })}
        onClick={() => useLanguagePicker.getState().show(tabId, status.path)}
      >
        {status.language || t('editor.status.plainText')}
      </button>
    </>
  );
}
