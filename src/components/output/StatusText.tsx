import { CircleCheck, CircleSlash, CircleX, Loader2 } from 'lucide-react';
import { useT } from '../../i18n';
import type { OutputChannel } from '../../store/output';

/** State of a run: spinner while it runs, then its end (code, duration). */
export function StatusText({ channel }: { channel: OutputChannel }) {
  const t = useT();
  const { status, exit } = channel;
  const seconds = exit ? ` · ${(exit.durationMs / 1000).toFixed(1)} s` : '';
  switch (status) {
    case 'starting':
    case 'running':
      return (
        <span className="run-status running" role="status">
          <Loader2 size={13} className="spin" aria-hidden />
          {t(`output.status.${status}`)}
        </span>
      );
    case 'succeeded':
      return (
        <span className="run-status ok" role="status">
          <CircleCheck size={13} aria-hidden />
          {t('output.status.succeeded') + seconds}
        </span>
      );
    case 'stopped':
      return (
        <span className="run-status" role="status">
          <CircleSlash size={13} aria-hidden />
          {t('output.status.stopped') + seconds}
        </span>
      );
    case 'failed':
      return (
        <span className="run-status error" role="status">
          <CircleX size={13} aria-hidden />
          {(exit?.code != null
            ? t('output.status.failed', { code: exit.code })
            : t('output.status.failedNoCode')) + seconds}
        </span>
      );
  }
}
