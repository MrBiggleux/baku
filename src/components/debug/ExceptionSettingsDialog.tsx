// "Exception Settings" (issue #73), as Visual Studio's window of that name: the common .NET
// exception types by namespace, each breaking when thrown or not (namespaces and the whole list
// checked at once, a mixed state when they differ), a search, the user's own types, the
// exceptions not handled by the user's code, and JavaScript's caught and uncaught exceptions
// with an optional condition. Saved per workspace with the breakpoints, sent at once to the
// running sessions (store/debug.ts); what each adapter receives: lib/debug/exceptions.ts.
import { ChevronRight, Plus, ShieldAlert, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import {
  DEFAULT_EXCEPTIONS,
  allState,
  breaksOnThrow,
  exceptionGroups,
  isTypeName,
  stateOf,
  withTypes,
  type ExceptionSettings,
} from '../../lib/debug/exceptions';
import { useBreakpoints, useWorkspaceBreakpoints } from '../../store/breakpoints';
import { Modal } from '../Modal';
import { Field } from '../ui';
import '../../styles/debug.css';

/** A check box that can show a mixed state (a namespace with some of its types checked). */
function TriCheck({
  state,
  onChange,
  label,
}: {
  state: boolean | 'mixed';
  onChange: (on: boolean) => void;
  label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  // React tip: `indeterminate` is a DOM property, not an attribute: set it after each render.
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'mixed';
  });
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={state === true}
      onChange={() => onChange(state !== true)}
    />
  );
}

export default function ExceptionSettingsDialog() {
  const t = useT();
  const workspace = useBreakpoints((s) => s.exceptionsOf);
  const { exceptions } = useWorkspaceBreakpoints(workspace);
  const [query, setQuery] = useState('');
  const [custom, setCustom] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const groups = useMemo(
    () => exceptionGroups(exceptions.custom, query),
    [exceptions.custom, query],
  );
  if (!workspace) return null;
  const store = useBreakpoints.getState();
  const close = () => store.editExceptions(null);
  const patch = (change: Partial<ExceptionSettings>) => store.setExceptions(workspace, change);
  const setTypes = (names: readonly string[], on: boolean) =>
    patch(withTypes(exceptions, names, on));
  const name = custom.trim();
  const addable = isTypeName(name) && !exceptions.custom.includes(name);
  const add = () => {
    if (!addable) return;
    patch({ custom: [...exceptions.custom, name], ...withTypes(exceptions, [name], true) });
    setCustom('');
  };
  const toggleGroup = (namespace: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(namespace)) next.add(namespace);
      return next;
    });

  return (
    <Modal
      open
      onClose={close}
      title={t('debug.exceptions.title')}
      icon={<ShieldAlert size={16} />}
      width={620}
      resizable="exception-settings"
      footer={
        <>
          <button
            type="button"
            className="btn"
            onClick={() => patch({ ...DEFAULT_EXCEPTIONS, custom: exceptions.custom })}
          >
            {t('debug.exceptions.restore')}
          </button>
          <span className="grow" />
          <button type="button" className="btn primary" onClick={close}>
            {t('common.close')}
          </button>
        </>
      }
    >
      <div className="exception-settings">
        <section aria-labelledby="exc-dotnet">
          <h3 id="exc-dotnet" className="exception-heading">
            {t('debug.exceptions.dotnet')}
          </h3>
          <label className="debug-check">
            <input
              type="checkbox"
              checked={exceptions.userUnhandled}
              onChange={(e) => patch({ userUnhandled: e.target.checked })}
            />
            {t('debug.exceptions.userUnhandled')}
          </label>
          <div className="exception-tools">
            <input
              className="input"
              type="search"
              value={query}
              placeholder={t('debug.exceptions.search')}
              aria-label={t('debug.exceptions.search')}
              data-autofocus
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div
            className="exception-tree"
            role="group"
            aria-label={t('debug.exceptions.thrownList')}
          >
            <label className="exception-row exception-all">
              <TriCheck
                state={allState(exceptions)}
                label={t('debug.exceptions.all')}
                onChange={(on) => patch({ thrown: on, types: {} })}
              />
              {t('debug.exceptions.all')}
            </label>
            {groups.map((group) => {
              const open = query.trim() !== '' || !collapsed.has(group.namespace);
              const label = group.namespace || t('debug.exceptions.noNamespace');
              return (
                <div key={group.namespace} className="exception-group">
                  <div className="exception-row exception-namespace">
                    <button
                      type="button"
                      className={`exception-twisty${open ? ' open' : ''}`}
                      aria-expanded={open}
                      aria-label={label}
                      onClick={() => toggleGroup(group.namespace)}
                    >
                      <ChevronRight size={13} />
                    </button>
                    <TriCheck
                      state={stateOf(exceptions, group.types)}
                      label={label}
                      onChange={(on) => setTypes(group.types, on)}
                    />
                    <span className="exception-name">{label}</span>
                    <span className="faint">{group.types.length}</span>
                  </div>
                  {open &&
                    group.types.map((type) => {
                      const short = type.slice(group.namespace.length + (group.namespace ? 1 : 0));
                      return (
                        <label key={type} className="exception-row exception-type" title={type}>
                          <input
                            type="checkbox"
                            checked={breaksOnThrow(exceptions, type)}
                            onChange={(e) => setTypes([type], e.target.checked)}
                          />
                          <span className="exception-name">{short}</span>
                          {exceptions.custom.includes(type) && (
                            <button
                              type="button"
                              className="icon-btn small"
                              aria-label={t('debug.exceptions.remove', { name: type })}
                              data-tip={t('debug.exceptions.remove', { name: type })}
                              onClick={(e) => {
                                e.preventDefault();
                                patch({
                                  custom: exceptions.custom.filter((c) => c !== type),
                                  ...withTypes(exceptions, [type], exceptions.thrown),
                                });
                              }}
                            >
                              <X size={12} />
                            </button>
                          )}
                        </label>
                      );
                    })}
                </div>
              );
            })}
            {!groups.length && <p className="faint">{t('debug.exceptions.none')}</p>}
          </div>
          <form
            className="exception-add"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <input
              className="input code"
              value={custom}
              placeholder="Contoso.Shop.OrderRejectedException"
              aria-label={t('debug.exceptions.add')}
              onChange={(e) => setCustom(e.target.value)}
            />
            <button type="submit" className="btn" disabled={!addable}>
              <Plus size={14} />
              {t('debug.exceptions.add')}
            </button>
          </form>
          <p className="field-help">{t('debug.exceptions.dotnetHelp')}</p>
        </section>
        <section aria-labelledby="exc-js">
          <h3 id="exc-js" className="exception-heading">
            {t('debug.exceptions.js')}
          </h3>
          <label className="debug-check">
            <input
              type="checkbox"
              checked={exceptions.jsCaught}
              onChange={(e) => patch({ jsCaught: e.target.checked })}
            />
            {t('debug.exceptions.jsCaught')}
          </label>
          <label className="debug-check">
            <input
              type="checkbox"
              checked={exceptions.jsUncaught}
              onChange={(e) => patch({ jsUncaught: e.target.checked })}
            />
            {t('debug.exceptions.jsUncaught')}
          </label>
          <Field
            label={t('debug.exceptions.jsCondition')}
            help={t('debug.exceptions.jsConditionHelp')}
          >
            <input
              className="input code"
              value={exceptions.jsCondition}
              placeholder='error.name == "MyError"'
              onChange={(e) => patch({ jsCondition: e.target.value })}
            />
          </Field>
        </section>
      </div>
    </Modal>
  );
}
