// Breakpoint editor (issue #42), as Visual Studio's "Breakpoint Settings": a condition (C#
// expression, evaluated by the debugger), a hit count (equal to, at least, a multiple of), a
// message to log instead of stopping (logpoint: `{expression}` replaced by its value), enabled
// or not. Opened from the gutter's menu, Shift+click in the gutter, or the Breakpoints panel.
import { CircleDot } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { breakpointLabel } from '../../lib/debug/breakpoints';
import { HIT_KINDS, hitCondition, hitParts, type HitKind } from '../../lib/debug/launch';
import { breakpointsOf, useBreakpoints, type EditRequest } from '../../store/breakpoints';
import { Modal } from '../Modal';
import { Select } from '../Select';
import { Field, Switch } from '../ui';
import '../../styles/debug.css';

type HitChoice = 'none' | HitKind;

function Form({ request }: { request: EditRequest }) {
  const t = useT();
  const store = useBreakpoints.getState();
  const existing = request.id
    ? breakpointsOf(request.workspace).breakpoints.find((b) => b.id === request.id)
    : undefined;
  const hits = hitParts(existing?.hitCondition);
  const [condition, setCondition] = useState(existing?.condition ?? '');
  const [hitKind, setHitKind] = useState<HitChoice>(hits?.kind ?? 'none');
  const [count, setCount] = useState(String(hits?.count ?? 2));
  const [log, setLog] = useState(existing?.logMessage ?? '');
  const [enabled, setEnabled] = useState(existing?.enabled ?? true);
  const close = () => store.edit(null);
  const save = () => {
    const hitText = hitKind === 'none' ? null : hitCondition(hitKind, Number(count));
    store.put(request.workspace, {
      id: existing?.id,
      path: existing?.path ?? request.path,
      line: existing?.line ?? request.line,
      enabled,
      ...(condition.trim() ? { condition: condition.trim() } : {}),
      ...(hitText ? { hitCondition: hitText } : {}),
      ...(log.trim() ? { logMessage: log } : {}),
    });
    close();
  };
  const label = breakpointLabel({
    id: '',
    path: existing?.path ?? request.path,
    line: existing?.line ?? request.line,
    enabled,
  });

  return (
    <Modal
      open
      onClose={close}
      title={t(existing ? 'debug.editor.editTitle' : 'debug.editor.newTitle', { place: label })}
      icon={<CircleDot size={16} />}
      width={520}
      footer={
        <>
          {existing && (
            <button
              type="button"
              className="btn danger"
              onClick={() => {
                store.remove(request.workspace, [existing.id]);
                close();
              }}
            >
              {t('debug.breakpoints.remove')}
            </button>
          )}
          <span className="grow" />
          <button type="button" className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="submit" form="breakpoint-form" className="btn primary">
            {t('common.save')}
          </button>
        </>
      }
    >
      <form
        id="breakpoint-form"
        className="breakpoint-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label={t('debug.editor.condition')} help={t('debug.editor.conditionHelp')}>
          <input
            className="input code"
            value={condition}
            placeholder="order.Total > 100"
            data-autofocus={request.focus !== 'log' && request.focus !== 'hit' ? true : undefined}
            onChange={(e) => setCondition(e.target.value)}
          />
        </Field>
        <div className="field">
          <span className="field-label" id="hit-label">
            {t('debug.editor.hitCount')}
          </span>
          <div className="breakpoint-hits">
            <Select<HitChoice>
              aria-label={t('debug.editor.hitCount')}
              value={hitKind}
              options={[
                { value: 'none', label: t('debug.editor.hits.none') },
                ...HIT_KINDS.map((kind) => ({
                  value: kind,
                  label: t(`debug.editor.hits.${kind}`),
                })),
              ]}
              onChange={setHitKind}
            />
            <input
              className="input"
              type="number"
              min={1}
              aria-label={t('debug.editor.hitValue')}
              disabled={hitKind === 'none'}
              value={count}
              data-autofocus={request.focus === 'hit' ? true : undefined}
              onChange={(e) => setCount(e.target.value)}
            />
          </div>
          <span className="field-help">{t('debug.editor.hitHelp')}</span>
        </div>
        <Field label={t('debug.editor.log')} help={t('debug.editor.logHelp')}>
          <input
            className="input code"
            value={log}
            placeholder="Order {order.Id}: {order.Total}"
            data-autofocus={request.focus === 'log' ? true : undefined}
            onChange={(e) => setLog(e.target.value)}
          />
        </Field>
        <label className="breakpoint-enabled">
          <Switch on={enabled} onChange={setEnabled} label={t('debug.editor.enabled')} />
          {t('debug.editor.enabled')}
        </label>
      </form>
    </Modal>
  );
}

export default function BreakpointDialog() {
  const request = useBreakpoints((s) => s.editing);
  // React tip: `key` gives each edited breakpoint a fresh form (its fields from that one).
  return request ? (
    <Form key={`${request.id}\n${request.path}\n${request.line}`} request={request} />
  ) : null;
}
