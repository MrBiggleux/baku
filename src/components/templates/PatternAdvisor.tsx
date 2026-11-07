// "What do you want to do?" of the "New from pattern" dialog (issue #97): the need, then up to
// three suggested templates from the AI (Settings › AI on) or from the guides (AI off). Picking
// one selects it and fills in the parameters the AI named. Part of the dialog's lazy chunk.
import { AnimatePresence, motion } from 'motion/react';
import { Sparkles, X } from 'lucide-react';
import { useId, type KeyboardEvent } from 'react';
import { useT } from '../../i18n';
import type { Suggestion } from '../../lib/templates/advisor';
import { textIn, type TemplateManifest } from '../../lib/templates/manifest';
import { openAiSettings } from '../../store/ai';
import { usePatternAdvisor } from '../../store/patternAdvisor';
import { Spinner } from '../ui';
import { withCode } from './withCode';

export function PatternAdvisor({
  templates,
  facts,
  language,
  picked,
  onPick,
}: {
  /** Templates of the language shown. */
  templates: readonly TemplateManifest[];
  /** The project facts given to the AI (`C# 12, nullable, .NET 8`). */
  facts: string;
  language: string;
  /** Id of the selected template (its card is marked). */
  picked: string | null;
  onPick(suggestion: Suggestion): void;
}) {
  const t = useT();
  const id = useId();
  // React tip: one selector per value keeps the re-renders to what changed.
  const need = usePatternAdvisor((s) => s.need);
  const status = usePatternAdvisor((s) => s.status);
  const advice = usePatternAdvisor((s) => s.advice);
  const offline = usePatternAdvisor((s) => s.offline);
  const { setNeed, ask, cancel, reset } = usePatternAdvisor.getState();
  const asking = status === 'asking';

  const submit = () => void ask(templates, facts, language);
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape' && asking) {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
  };

  const note =
    status === 'error'
      ? t('patterns.advisor.failed')
      : offline === 'off'
        ? t('patterns.advisor.off')
        : offline === 'missing'
          ? t('patterns.advisor.missing')
          : null;

  return (
    <section className="pattern-advisor" aria-labelledby={`${id}-label`}>
      <label id={`${id}-label`} htmlFor={`${id}-need`} className="pattern-advisor-label">
        <Sparkles size={14} aria-hidden /> {t('patterns.advisor.label')}
      </label>
      <div className="pattern-advisor-row">
        <textarea
          id={`${id}-need`}
          className="input pattern-advisor-need"
          rows={2}
          value={need}
          placeholder={t('patterns.advisor.placeholder')}
          aria-describedby={`${id}-help`}
          onChange={(e) => setNeed(e.target.value)}
          onKeyDown={onKey}
        />
        <div className="pattern-advisor-buttons">
          {asking ? (
            <button type="button" className="btn ghost" onClick={cancel}>
              {t('patterns.advisor.stop')}
            </button>
          ) : (
            <button type="button" className="btn primary" disabled={!need.trim()} onClick={submit}>
              <Sparkles size={14} aria-hidden /> {t('patterns.advisor.suggest')}
            </button>
          )}
          {(need || advice) && !asking && (
            <button
              type="button"
              className="icon-btn small"
              aria-label={t('patterns.advisor.clear')}
              data-tip={t('patterns.advisor.clear')}
              onClick={reset}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>
      <p id={`${id}-help`} className="faint pattern-advisor-help">
        {t('patterns.advisor.help')}
      </p>
      <div aria-live="polite">
        {asking && (
          <p className="faint pattern-advisor-status" role="status">
            <Spinner /> {t('patterns.advisor.asking')}
          </p>
        )}
        {note && (
          <p className="faint pattern-advisor-note">
            {note}{' '}
            <button type="button" className="link-btn" onClick={openAiSettings}>
              {t('patterns.advisor.turnOn')}
            </button>
          </p>
        )}
        {advice && !advice.suggestions.length && (
          <p className="faint pattern-advisor-status">{t('patterns.advisor.none')}</p>
        )}
        {advice && advice.suggestions.length > 0 && (
          <ul className="pattern-suggestions" aria-label={t('patterns.advisor.suggestions')}>
            <AnimatePresence initial>
              {advice.suggestions.map((s, index) => {
                const manifest = templates.find((m) => m.id === s.id);
                if (!manifest) return null;
                const filled = Object.keys(s.inputs).length;
                return (
                  <motion.li
                    key={s.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, delay: index * 0.06 }}
                  >
                    <button
                      type="button"
                      className={`pattern-suggestion${picked === s.id ? ' picked' : ''}`}
                      aria-pressed={picked === s.id}
                      onClick={() => onPick(s)}
                    >
                      <span className="pattern-suggestion-head">
                        <span className="pattern-suggestion-title">
                          {textIn(manifest.title, language)}
                        </span>
                        <span className="pattern-badge source">
                          {t(
                            advice.source === 'ai'
                              ? 'patterns.advisor.fromAi'
                              : 'patterns.advisor.fromGuides',
                          )}
                        </span>
                      </span>
                      {s.reason && (
                        <span className="pattern-suggestion-reason">{withCode(s.reason)}</span>
                      )}
                      {filled > 0 && (
                        <span className="faint pattern-suggestion-filled">
                          {t('patterns.advisor.filled', { count: filled })}
                        </span>
                      )}
                    </button>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
        {advice?.advice && (
          <details className="pattern-advice">
            <summary>{t('patterns.advisor.advice')}</summary>
            <p>{withCode(advice.advice)}</p>
          </details>
        )}
      </div>
    </section>
  );
}
