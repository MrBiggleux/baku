// Texts shared by the EF panel and document (ADR 0018).
import type { Translate } from '../../i18n';
import { describeError } from '../../i18n/errors';
import type { ProbeState } from '../../store/ef';

/** Why the model of a project could not be read. */
export function problemText(t: Translate, probe: Extract<ProbeState, { status: 'failed' }>) {
  return probe.stage === 'build' ? t('ef.problem.build') : describeError(probe.error, t);
}

/** Labels of the diagram marks (`lib/ef/graph.ts`). */
export const graphLabels = (t: Translate) => ({
  pk: t('ef.tags.pk'),
  fk: t('ef.tags.fk'),
  owned: t('ef.tags.owned'),
  keyless: t('ef.tags.keyless'),
  view: t('ef.view'),
  abstract: t('ef.tags.abstract'),
  complex: t('ef.tags.complex'),
});
