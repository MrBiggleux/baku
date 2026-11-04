// From Gitsune ae9906a `src/components/NotificationCenter.tsx`; differences: English comments,
// generic (no repository link, no logs folder: not in the backend contract yet), `source` shown
// as text, relative times with `Intl.RelativeTimeFormat`, panel focused when opened and Escape
// giving the focus back to the bell, panel placed below or above the bell; filters by level
// with counts, read marks per entry (information and successes read once seen, errors and
// warnings until marked), action button of an entry, level said to screen readers (issue #68).
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  BellOff,
  Check,
  CheckCheck,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Copy,
  Info,
  Trash2,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useT } from '../i18n';
import {
  countByKind,
  filterNotifications,
  notificationText,
  NOTIFICATION_KINDS,
  relativeTime,
  type AppNotification,
  type NotificationFilter,
  type NotificationKind,
} from '../lib/notifications';
import { runNotificationAction, useNotifications } from '../store/notifications';
import { notify } from '../store/toasts';
import { Segmented } from './ui';

const ICONS: Record<NotificationKind, LucideIcon> = {
  error: CircleAlert,
  warning: TriangleAlert,
  info: Info,
  success: CircleCheck,
};

/**
 * Bell (to place in a status bar or a title bar): badge with the number of unread notifications
 * (red when there are errors), and the history to read at one's own pace. When the panel closes,
 * information and successes become read; errors and warnings stay unread until they are marked
 * (or their action is run). New ones stay visible while reading.
 */
export function NotificationCenter() {
  const t = useT();
  const items = useNotifications((s) => s.items);
  const [open, setOpen] = useState(false);
  // React tip: a "callback ref" to a state makes the element usable during rendering (a
  // `useRef` must not be read during rendering).
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const unread = items.filter((n) => !n.read);
  const unreadErrors = unread.some((n) => n.kind === 'error');
  // New notification: the bell rings for an instant. React tip: comparing with the previous
  // value kept in a ref avoids an extra state and render.
  const [ring, setRing] = useState(0);
  const latest = items[0] ? `${items[0].id}:${items[0].count}` : '';
  const seen = useRef(latest);
  useEffect(() => {
    if (latest && latest !== seen.current) setRing((r) => r + 1);
    seen.current = latest;
  }, [latest]);

  // React tip: `useCallback` keeps the same function between renders, so the panel's listeners
  // (an effect depending on it) are not removed and added again on every render.
  const close = useCallback(
    (restoreFocus: boolean) => {
      setOpen(false);
      useNotifications.getState().markSeen();
      if (restoreFocus) button?.focus();
    },
    [button],
  );
  const label = unread.length
    ? t('ui.notifications.openUnread', { count: unread.length })
    : t('ui.notifications.title');

  return (
    <>
      <button
        ref={setButton}
        type="button"
        className={`icon-btn notification-bell${open ? ' active' : ''}`}
        data-tip={label}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => (open ? close(false) : setOpen(true))}
      >
        <Bell size={16} key={ring} className={ring ? 'ring' : undefined} aria-hidden />
        {unread.length > 0 && (
          <span className={`notification-badge${unreadErrors ? ' error' : ''}`} aria-hidden>
            {unread.length > 99 ? '99+' : unread.length}
          </span>
        )}
      </button>
      <AnimatePresence>
        {open && <NotificationPanel anchor={button} onClose={close} />}
      </AnimatePresence>
    </>
  );
}

function NotificationPanel({
  anchor,
  onClose,
}: {
  anchor: HTMLElement | null;
  onClose: (restoreFocus: boolean) => void;
}) {
  const t = useT();
  const items = useNotifications((s) => s.items);
  const { clear, markAllRead } = useNotifications.getState();
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const ref = useRef<HTMLDivElement>(null);
  // Relative time computed again every 30 s while the panel is open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  // Focus in the panel when it opens (keyboard users land in it).
  useEffect(() => {
    ref.current?.focus();
  }, []);
  // Closing: click outside (except on the bell, which handles it) or Escape.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !anchor?.contains(target)) onClose(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.menu')) return;
      e.stopPropagation();
      onClose(true);
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [anchor, onClose]);

  // Below the bell, or above it when the bell is in the lower half (status bar).
  const rect = anchor?.getBoundingClientRect();
  const up = !!rect && rect.top > window.innerHeight / 2;
  const right = rect ? Math.max(8, window.innerWidth - rect.right - 4) : 8;
  const position = up
    ? { right, bottom: Math.max(8, window.innerHeight - rect.top + 6) }
    : { right, top: rect ? rect.bottom + 6 : 48 };
  const shown = filterNotifications(items, filter);
  const counts = countByKind(items);

  return (
    <motion.div
      ref={ref}
      className={`notifications${up ? ' up' : ''}`}
      style={position}
      role="dialog"
      aria-label={t('ui.notifications.title')}
      tabIndex={-1}
      initial={{ opacity: 0, y: up ? 6 : -6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: up ? 4 : -4, transition: { duration: 0.1 } }}
      transition={{ duration: 0.15, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <header>
        <h4>{t('ui.notifications.title')}</h4>
        <span className="grow" />
        <button
          type="button"
          className="icon-btn small"
          data-tip={t('ui.notifications.markRead')}
          aria-label={t('ui.notifications.markRead')}
          disabled={!items.some((n) => !n.read)}
          onClick={markAllRead}
        >
          <CheckCheck size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          data-tip={t('ui.notifications.clear')}
          aria-label={t('ui.notifications.clear')}
          disabled={items.length === 0}
          onClick={clear}
        >
          <Trash2 size={14} />
        </button>
      </header>
      <div className="notifications-filters">
        <Segmented
          value={filter}
          aria-label={t('ui.notifications.filter')}
          options={[
            { value: 'all', label: t('ui.notifications.all') },
            ...NOTIFICATION_KINDS.map((kind) => {
              const Icon = ICONS[kind];
              const name = t(`ui.notifications.kinds.${kind}`);
              return {
                value: kind,
                title: name,
                label: (
                  <span className={`notification-filter ${kind}`}>
                    <Icon size={13} aria-hidden />
                    <span className="sr-only">{name}</span>
                    {counts[kind]}
                  </span>
                ),
              };
            }),
          ]}
          onChange={setFilter}
        />
      </div>
      {shown.length === 0 ? (
        <p className="notifications-empty">
          <BellOff size={18} aria-hidden />
          {filter === 'all' ? t('ui.notifications.empty') : t('ui.notifications.emptyKind')}
        </p>
      ) : (
        <ul>
          {shown.map((n, i) => (
            <NotificationRow key={n.id} n={n} index={i} now={now} />
          ))}
        </ul>
      )}
    </motion.div>
  );
}

/** React tip: `memo` with stable props (the entry, numbers): rows are not rendered again for nothing. */
const NotificationRow = memo(function NotificationRow({
  n,
  index,
  now,
}: {
  n: AppNotification;
  index: number;
  now: number;
}) {
  const t = useT();
  const locale = useLocale();
  const [expanded, setExpanded] = useState(false);
  const Icon = ICONS[n.kind];
  const action = n.action;
  const copy = () => {
    void navigator.clipboard.writeText(notificationText(n));
    notify.flash(t('ui.copied'));
  };
  return (
    <li
      className={`notification ${n.kind}${n.read ? '' : ' unread'}`}
      style={{ animationDelay: `${Math.min(index, 8) * 25}ms` }}
    >
      <Icon size={15} className="kind" aria-hidden />
      <div className="body">
        <p className="text">
          <span className="sr-only">{t(`ui.notifications.level.${n.kind}`)}: </span>
          {n.title}
        </p>
        {n.detail && (
          <button
            type="button"
            className="notification-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((e) => !e)}
          >
            <ChevronRight size={12} className={expanded ? 'open' : undefined} aria-hidden />
            {expanded ? t('ui.notifications.hideDetail') : t('ui.notifications.showDetail')}
          </button>
        )}
        {n.detail && expanded && <pre className="notification-detail">{n.detail}</pre>}
        {action && (
          <button
            type="button"
            className="notification-action"
            onClick={() => {
              useNotifications.getState().markRead(n.id);
              runNotificationAction(action);
            }}
          >
            {action.label}
          </button>
        )}
        <p className="meta">
          {n.source && <span className="notification-source">{n.source}</span>}
          {n.source && <span aria-hidden>·</span>}
          <time
            dateTime={new Date(n.at).toISOString()}
            title={new Date(n.at).toLocaleString(locale)}
          >
            {relativeTime(n.at, now, locale)}
          </time>
          {n.code && <span className="notification-code">{n.code}</span>}
          {n.count > 1 && (
            <span className="count">{t('ui.notifications.repeated', { count: n.count })}</span>
          )}
        </p>
      </div>
      <div className="actions">
        {!n.read && (
          <button
            type="button"
            className="icon-btn small"
            data-tip={t('ui.notifications.markOneRead')}
            aria-label={t('ui.notifications.markOneRead')}
            onClick={() => useNotifications.getState().markRead(n.id)}
          >
            <Check size={12} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn small"
          data-tip={t('ui.notifications.copy')}
          aria-label={t('ui.notifications.copy')}
          onClick={copy}
        >
          <Copy size={12} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          data-tip={t('ui.notifications.remove')}
          aria-label={t('ui.notifications.remove')}
          onClick={() => useNotifications.getState().remove(n.id)}
        >
          <X size={12} />
        </button>
      </div>
    </li>
  );
});
