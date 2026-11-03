// Setup of a spec coverage review (issue #64): the spec documents among the composer's chips
// (Confluence pages, Jira issues), the scope (the branch's changes against its base by default,
// a folder, or the whole solution), and the honest limits, before the run starts.
import { ClipboardCheck, Info, Play } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { PluginIcon } from '../../plugins/ui/icons';
import { useAiChat, useAiDialogs } from '../../store/aiChat';
import { useLayout } from '../../store/layout';
import type { ScopeChoice } from '../../store/specReviewRun';
import { Modal } from '../Modal';
import { Field, Segmented } from '../ui';
import { chipText } from './chipText';
import { useAiContextSources } from './contextSources';

type ScopeKind = ScopeChoice['kind'];

export default function SpecReviewSetup() {
  const t = useT();
  const setup = useAiDialogs((s) => s.setup);
  const tabId = setup?.tabId ?? '';
  const manual = useAiChat((s) => s.tabs[tabId]?.manual);
  const busy = useAiChat((s) => !!s.tabs[tabId]?.busy);
  const docs = useMemo(() => (manual ?? []).filter((c) => c.doc), [manual]);
  const sources = useAiContextSources();
  const [unticked, setUnticked] = useState<string[]>([]);
  const [scope, setScope] = useState<ScopeKind>('diff');
  const [base, setBase] = useState('');
  const [folder, setFolder] = useState('');
  const chosen = docs.filter((d) => !unticked.includes(d.id));
  const close = () => useAiDialogs.setState({ setup: null });

  const start = () => {
    if (!chosen.length || busy) return;
    const choice: ScopeChoice =
      scope === 'diff'
        ? { kind: 'diff', base: base.trim() || undefined }
        : scope === 'folder'
          ? { kind: 'folder', path: folder.trim().replace(/\\/g, '/') }
          : { kind: 'solution' };
    close();
    useLayout.getState().show('ai');
    void useAiChat.getState().reviewSpec(tabId, chosen, choice);
  };

  return (
    <Modal
      open={!!setup}
      onClose={close}
      title={t('ai.review.setupTitle')}
      icon={<ClipboardCheck size={18} />}
      width={620}
      className="ai-review-setup"
      footer={
        <>
          <span className="grow" />
          <button type="button" className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!chosen.length || busy || (scope === 'folder' && !folder.trim())}
            onClick={start}
          >
            <Play size={14} /> {t('ai.review.start')}
          </button>
        </>
      }
    >
      <fieldset className="ai-review-docs">
        <legend>{t('ai.review.documents')}</legend>
        {docs.length ? (
          docs.map((chip) => (
            <label key={chip.id} className="check">
              <input
                type="checkbox"
                checked={!unticked.includes(chip.id)}
                onChange={(e) =>
                  setUnticked((list) =>
                    e.target.checked ? list.filter((id) => id !== chip.id) : [...list, chip.id],
                  )
                }
              />
              <span className="ellipsis">{chipText(chip, t)}</span>
            </label>
          ))
        ) : (
          <p className="faint">
            {sources.length ? t('ai.review.noDocument') : t('ai.review.noSource')}
          </p>
        )}
        {sources.length > 0 && (
          <div className="ai-review-add">
            {sources.map((source) => (
              <button
                key={`${source.pluginId}/${source.provider}`}
                type="button"
                className="btn small"
                onClick={() => useAiDialogs.setState({ picker: { tabId, source, query: '' } })}
              >
                <PluginIcon name={source.icon} size={12} />{' '}
                {t('ai.review.addFrom', { source: source.title })}
              </button>
            ))}
          </div>
        )}
      </fieldset>
      <div className="ai-review-scope">
        <span className="field-label">{t('ai.review.scope')}</span>
        <Segmented
          value={scope}
          onChange={setScope}
          aria-label={t('ai.review.scope')}
          options={(['diff', 'folder', 'solution'] as const).map((value) => ({
            value,
            label: t(`ai.review.scopes.${value}`),
          }))}
        />
        {scope === 'diff' && (
          <Field label={t('ai.review.base')} help={t('ai.review.baseHint')}>
            <input
              className="input"
              value={base}
              placeholder="origin/main"
              onChange={(e) => setBase(e.target.value)}
            />
          </Field>
        )}
        {scope === 'folder' && (
          <Field label={t('ai.review.folder')}>
            <input
              className="input"
              value={folder}
              placeholder="src/Contoso.Shop.Api"
              onChange={(e) => setFolder(e.target.value)}
            />
          </Field>
        )}
      </div>
      <p className="ai-review-limits" role="note">
        <Info size={14} aria-hidden /> {t('ai.review.limits')}
      </p>
    </Modal>
  );
}
