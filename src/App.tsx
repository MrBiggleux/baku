import { useEffect, useState } from 'react';
import { backend } from './lib/backend';
import type { AppInfo } from './lib/types';

/** Application shell (temporary start page until the IDE layout, issue #9). */
export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    void backend.appInfo().then(setInfo);
  }, []);

  return (
    <main className="start">
      <img src="/baku.svg" alt="" width={96} height={96} />
      <h1>Baku</h1>
      {info && <p>{info.version}</p>}
    </main>
  );
}
