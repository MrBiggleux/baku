// Picker of a plugin's documents for the AI panel (issue #64): the provider's search as the user
// types (debounced), the results, and the document the user picks, fetched only then and added
// as a context chip (its size shown, its text redacted and budgeted like any context).
import { Search } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { AiContextItem } from '@baku/plugin-api';
import { describeError, useT } from '../../i18n';
import { documentChip } from '../../lib/ai/context';
import { fetchAiContext, searchAiContext } from '../../plugins/aiContext';
import { PluginIcon } from '../../plugins/ui/icons';
import { useAiChat, useAiDialogs } from '../../store/aiChat';
import { Modal } from '../Modal';
import { Spinner } from '../ui';

export default function ContextPicker() {
  const t = useT();
  const picker = useAiDialogs((s) => s.picker);
  // React tip: the panel mounts this window with a `key` per provider, so its state starts
  // afresh for each one (the initial query comes from `@`), without an effect resetting it.
  const [query, setQuery] = useState(() => useAiDialogs.getState().picker?.query ?? '');
  const [items, setItems] = useState<AiContextItem[]>([]);
  const [active, setActive] = useState(0);
  const [state, setState] = useState<'idle' | 'searching' | 'fetching'>('idle');
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const source = picker?.source;

  // The provider's search, 300 ms after the last key; the previous one is cancelled.
  useEffect(() => {
    if (!source) return;
    const timer = setTimeout(() => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setState('searching');
      setError(null);
      searchAiContext(source.pluginId, source.provider, query, controller.signal).then(
        (found) => {
          if (controller.signal.aborted) return;
          setItems(found);
          setActive(0);
          setState('idle');
        },
        (e) => {
          if (controller.signal.aborted) return;
          setItems([]);
          setError(`${t('ai.context.picker.failed')}: ${describeError(e, t)}`);
          setState('idle');
        },
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [source, query, t]);

  const close = () => {
    abort.current?.abort();
    useAiDialogs.setState({ picker: null });
  };

  const choose = async (item: AiContextItem | undefined) => {
    if (!item || !picker || !source || state === 'fetching') return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setState('fetching');
    setError(null);
    try {
      const doc = await fetchAiContext(
        source.pluginId,
        source.provider,
        item.id,
        controller.signal,
      );
      useAiChat.getState().addChip(
        picker.tabId,
        documentChip({
          pluginId: source.pluginId,
          provider: source.provider,
          item: item.id,
          source: source.title,
          title: doc.title || item.title,
          url: doc.url ?? item.url,
          markdown: doc.markdown,
          size: doc.size,
          canComment: source.comment,
        }),
      );
      close();
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(`${t('ai.context.picker.fetchFailed')}: ${describeError(e, t)}`);
      setState('idle');
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!items.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + step + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void choose(items[active]);
    }
  };

  const listId = 'ai-context-results';
  return (
    <Modal
      open={!!picker}
      onClose={close}
      title={source ? t('ai.context.addFrom', { source: source.title }) : ''}
      icon={<PluginIcon name={source?.icon} size={18} />}
      width={620}
      className="ai-context-picker"
    >
      <label className="ai-picker-search">
        <Search size={14} aria-hidden />
        <input
          className="input"
          data-autofocus
          value={query}
          placeholder={source?.placeholder ?? t('ai.context.picker.search')}
          aria-label={t('ai.context.picker.search')}
          role="combobox"
          aria-expanded={items.length > 0}
          aria-controls={listId}
          aria-activedescendant={items.length ? `${listId}-${active}` : undefined}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {state !== 'idle' && <Spinner />}
      </label>
      <p className="faint ai-picker-hint">{t('ai.context.picker.hint')}</p>
      {error && (
        <p className="ai-picker-error" role="alert">
          {error}
        </p>
      )}
      <ul
        className="ai-picker-results"
        role="listbox"
        id={listId}
        aria-label={t('ai.context.picker.results')}
        aria-busy={state !== 'idle'}
      >
        {items.map((item, i) => (
          <li
            key={item.id}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            className={i === active ? 'active' : ''}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void choose(item)}
            onMouseEnter={() => setActive(i)}
          >
            <PluginIcon name={item.icon ?? source?.icon} size={14} />
            <span className="ai-picker-text">
              <span className="ellipsis">{item.title}</span>
              {item.description && <span className="faint ellipsis">{item.description}</span>}
            </span>
          </li>
        ))}
      </ul>
      <p className="faint ai-picker-status" role="status">
        {state === 'fetching'
          ? t('ai.context.picker.fetching')
          : state === 'searching'
            ? t('ai.context.picker.searching')
            : !items.length && !error
              ? t('ai.context.picker.none')
              : ''}
      </p>
    </Modal>
  );
}
