// Small pieces shared by the WF3 panel and the workflow view (ADR 0020, WF-M1).
import { useT } from '../../i18n';

/** Complexity 1 to 5 as five dots (the value is in the label for screen readers). */
export function ComplexityMeter({ value }: { value: number }) {
  const t = useT();
  const label = t('wf3.complexity', { value });
  return (
    <span className={`wf3-meter level-${value}`} role="img" aria-label={label} data-tip={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className={n <= value ? 'on' : undefined} />
      ))}
    </span>
  );
}
