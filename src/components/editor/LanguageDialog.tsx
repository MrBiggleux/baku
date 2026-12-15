// Language mode of a file (issue #71): chosen by hand for this file or for every file of its
// extension, or detected again from its name. Opened from the language item of the status bar
// or the palette; the choice is kept (store/languageOverrides.ts) and the open documents change
// language at once (editor facade). Part of the editor chunk.
import { Languages } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { documentLanguage, documentText } from '../../editor';
import { detectLanguage, languageById, LANGUAGES, PLAIN_TEXT } from '../../editor/languages';
import { detectNoteLanguage } from '../../lib/notes/detect';
import { isNote } from '../../lib/notes/documents';
import { noteTitleOf } from '../../store/notes';
import { absolutePath, fileName } from '../../lib/editorActions';
import {
  extensionOf,
  useLanguageOverrides,
  useLanguagePicker,
} from '../../store/languageOverrides';
import { Modal } from '../Modal';
import { Select } from '../Select';
import { Segmented, Setting } from '../ui';

export function LanguageDialog({ root }: { root: string }) {
  const t = useT();
  const target = useLanguagePicker((s) => s.target);
  const hide = useLanguagePicker((s) => s.hide);
  return (
    <Modal
      open={!!target}
      onClose={hide}
      title={t('groups.language.title')}
      icon={<Languages size={16} />}
      width={460}
    >
      {/* React tip: a key per document resets the form's state for each opening. */}
      {target && (
        <LanguageForm
          key={`${target.tabId}\n${target.path}`}
          root={root}
          tabId={target.tabId}
          path={target.path}
          onDone={hide}
        />
      )}
    </Modal>
  );
}

type Scope = 'file' | 'extension';

function LanguageForm({
  root,
  tabId,
  path,
  onDone,
}: {
  root: string;
  tabId: string;
  path: string;
  onDone: () => void;
}) {
  const t = useT();
  const absolute = absolutePath(root, path);
  const extension = extensionOf(path);
  const overrides = useLanguageOverrides();
  const chosenFile = overrides.files[absolute];
  const chosenExtension = extension ? overrides.extensions[extension] : undefined;
  // A note has no name: its language is detected from its text.
  const detected = isNote(path)
    ? languageById(detectNoteLanguage(documentText(tabId, path) ?? ''))
    : detectLanguage(path);
  const current = documentLanguage(tabId, path) ?? detected;
  const [language, setLanguage] = useState(current.id);
  const [scope, setScope] = useState<Scope>(chosenExtension && !chosenFile ? 'extension' : 'file');
  const options = useMemo(
    () => [
      { value: PLAIN_TEXT.id, label: t('groups.language.plainText') },
      ...[...LANGUAGES]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((l) => ({ value: l.id, label: l.name })),
    ],
    [t],
  );
  const apply = () => {
    const { setFile, setExtension } = useLanguageOverrides.getState();
    // The detected language chosen again: nothing to remember.
    const value = language === detected.id ? null : language;
    if (scope === 'extension' && extension) {
      setExtension(extension, value);
      setFile(absolute, null);
    } else setFile(absolute, value);
    onDone();
  };
  const reset = () => {
    const { setFile, setExtension } = useLanguageOverrides.getState();
    setFile(absolute, null);
    if (extension) setExtension(extension, null);
    onDone();
  };
  return (
    <form
      className="language-form"
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <p className="faint">
        {isNote(path) ? noteTitleOf(path) : fileName(path)} ·{' '}
        {chosenFile || chosenExtension
          ? t('groups.language.chosen')
          : t('groups.language.detected', {
              name: detected.name || t('groups.language.plainText'),
            })}
      </p>
      <Setting title={t('groups.language.language')}>
        <Select
          className="settings-select"
          aria-label={t('groups.language.language')}
          value={language}
          options={options}
          onChange={setLanguage}
        />
      </Setting>
      {extension && (
        <Setting title={t('groups.language.scope')}>
          <Segmented<Scope>
            aria-label={t('groups.language.scope')}
            value={scope}
            options={[
              { value: 'file', label: t('groups.language.scopeFile') },
              {
                value: 'extension',
                label: t('groups.language.scopeExtension', { ext: extension }),
              },
            ]}
            onChange={setScope}
          />
        </Setting>
      )}
      <div className="rename-actions">
        <button
          type="button"
          className="btn ghost"
          disabled={!chosenFile && !chosenExtension}
          onClick={reset}
        >
          {t('groups.language.reset')}
        </button>
        <button type="button" className="btn ghost" onClick={onDone}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn primary" data-autofocus>
          {t('groups.language.apply')}
        </button>
      </div>
    </form>
  );
}
