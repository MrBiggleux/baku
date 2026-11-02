import { useEffect, useState } from 'react';
import { describeError, useT } from '../i18n';
import { backend } from '../lib/backend';
import type { AppInfo } from '../lib/types';
import { PanelsMenu } from './dock/PanelsMenu';

/** Start page, in the centre of the dock while no file is open (temporary, issue #9). */
export function StartPage() {
  const t = useT();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    void backend.appInfo().then(setInfo, setError);
  }, []);

  return (
    <div className="start">
      {/* Until the title bar and its View menu exist: show or close the panels. */}
      <div className="start-toolbar">
        <PanelsMenu />
      </div>
      <img src="/baku.svg" alt="" width={96} height={96} />
      <h1>Baku</h1>
      <p className="muted">{t('common.tagline')}</p>
      <p className="faint" aria-live="polite">
        {error
          ? describeError(error, t)
          : info
            ? t('common.version', { version: info.version })
            : t('common.loading')}
      </p>
    </div>
  );
}
