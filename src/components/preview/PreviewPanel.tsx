// Live component preview panel (like the XAML designer): the component of the active editor
// (React, Angular, AngularJS) rendered for real by the project's Vite in a frame, at the width
// of a phone, a tablet or a desktop, on a light, dark or checked background; its props edited
// as JSON and applied at once (no reload), the actions it calls listed, its errors shown. The
// file's changes come through Vite's hot reload when it is saved. Loaded with `React.lazy`.
import {
  ExternalLink,
  Eye,
  Loader2,
  Monitor,
  Play,
  RotateCw,
  Smartphone,
  Square,
  Tablet,
  TriangleAlert,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { describeError, useT } from '../../i18n';
import { editorPort } from '../../lib/ai/editorPort';
import { backend } from '../../lib/backend';
import { MESSAGES } from '../../lib/preview/harness';
import { useEditors } from '../../store/editors';
import { previewSimulated, usePreview } from '../../store/preview';
import { useActiveTab } from '../../store/workspace';
import type { PanelProps } from '../dock/panels';
import { Select } from '../Select';
import { Empty, Segmented } from '../ui';
import '../../styles/preview.css';

type Device = 'fill' | 'phone' | 'tablet' | 'desktop';
const WIDTHS: Record<Device, number | null> = {
  fill: null,
  phone: 375,
  tablet: 768,
  desktop: 1280,
};
type Background = 'light' | 'dark' | 'checker';

export default function PreviewPanel(_: PanelProps) {
  const t = useT();
  const tab = useActiveTab();
  if (!tab.workspace) return <Empty icon={<Eye size={28} />} title={t('preview.noWorkspace')} />;
  // React tip: `key` gives each main tab its own frame and listeners.
  return <PreviewView key={tab.id} tabId={tab.id} />;
}

function PreviewView({ tabId }: { tabId: string }) {
  const t = useT();
  const preview = usePreview((s) => s.tabs[tabId]);
  const active = useEditors((s) => s.tabs[tabId]?.active ?? null);
  const store = usePreview.getState();
  const frame = useRef<HTMLIFrameElement>(null);
  const [device, setDevice] = useState<Device>('fill');
  const [background, setBackground] = useState<Background>('light');
  const [live, setLive] = useState(true);

  // The active editor's component, read again as it is typed (its props, its exports).
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let stop: (() => void) | undefined;
    void editorPort().then((port) => {
      if (!alive || !port) return;
      const read = () => {
        const text = port.documentText(tabId, active);
        if (text !== undefined) usePreview.getState().follow(tabId, active, text);
      };
      read();
      stop = port.onDocumentChange(tabId, active, read);
    });
    return () => {
      alive = false;
      stop?.();
    };
  }, [tabId, active]);

  const component = preview?.components.find((c) => c.name === preview.component) ?? null;
  const propsText = (component && preview?.props[component.name]) ?? '{}';
  const parsed = useMemo(() => {
    try {
      return { value: JSON.parse(propsText) as Record<string, unknown>, error: null };
    } catch (error) {
      return { value: null, error: String((error as Error).message) };
    }
  }, [propsText]);

  // The props reach the page as they are typed (valid JSON only), and when it is ready.
  const send = () => {
    if (!parsed.value) return;
    // For the page of the preview only: the frame may have navigated elsewhere. The simulated
    // one (demo) has the origin of Baku itself.
    const target =
      previewSimulated || !preview?.url ? location.origin : new URL(preview.url).origin;
    frame.current?.contentWindow?.postMessage(
      { type: MESSAGES.props, props: parsed.value },
      target,
    );
  };
  useEffect(() => {
    if (live) send();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed.value, live]);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !e.data || typeof e.data !== 'object')
        return;
      if (e.data.type === MESSAGES.ready) send();
      else usePreview.getState().receive(tabId, e.data);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  });

  if (!preview?.file)
    return (
      <Empty icon={<Eye size={28} />} title={t('preview.empty')}>
        {t('preview.emptyHint')}
      </Empty>
    );

  const running = preview.status !== 'idle';
  const width = WIDTHS[device];
  const fileName = preview.file.split('/').pop();
  return (
    <div className="preview-panel">
      <div className="preview-toolbar" role="toolbar" aria-label={t('preview.title')}>
        <span className="preview-file" title={preview.file}>
          <span className={`preview-badge fw-${preview.framework}`}>
            {t(`preview.frameworks.${preview.framework}`)}
          </span>
          {fileName}
        </span>
        {preview.components.length > 1 && (
          <Select
            className="preview-component"
            aria-label={t('preview.component')}
            value={preview.component ?? ''}
            options={preview.components.map((c) => ({ value: c.name, label: c.name }))}
            onChange={(value) => store.select(tabId, value)}
          />
        )}
        <span className="grow" />
        {running ? (
          <>
            <button
              type="button"
              className="icon-btn small"
              aria-label={t('preview.reload')}
              data-tip={t('preview.reload')}
              onClick={() => void store.start(tabId)}
            >
              <RotateCw size={14} />
            </button>
            {preview.url && !previewSimulated && (
              <button
                type="button"
                className="icon-btn small"
                aria-label={t('preview.openBrowser')}
                data-tip={t('preview.openBrowser')}
                onClick={() => void backend.openUrl(preview.url!)}
              >
                <ExternalLink size={14} />
              </button>
            )}
            <button type="button" className="btn small" onClick={() => store.stop(tabId)}>
              <Square size={12} aria-hidden /> {t('preview.stop')}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn small primary"
            disabled={!component}
            onClick={() => void store.start(tabId)}
          >
            <Play size={12} aria-hidden /> {t('preview.start')}
          </button>
        )}
      </div>
      <div className="preview-devices">
        <Segmented<Device>
          value={device}
          onChange={setDevice}
          aria-label={t('preview.device')}
          options={[
            { value: 'fill', label: t('preview.devices.fill') },
            {
              value: 'phone',
              label: <Smartphone size={13} aria-label={t('preview.devices.phone')} />,
            },
            {
              value: 'tablet',
              label: <Tablet size={13} aria-label={t('preview.devices.tablet')} />,
            },
            {
              value: 'desktop',
              label: <Monitor size={13} aria-label={t('preview.devices.desktop')} />,
            },
          ]}
        />
        <Segmented<Background>
          value={background}
          onChange={setBackground}
          aria-label={t('preview.background')}
          options={[
            { value: 'light', label: t('preview.backgrounds.light') },
            { value: 'dark', label: t('preview.backgrounds.dark') },
            { value: 'checker', label: t('preview.backgrounds.checker') },
          ]}
        />
        {width && <span className="faint preview-width">{width} px</span>}
      </div>
      {preview.error != null && (
        <p className="preview-error" role="alert">
          <TriangleAlert size={13} aria-hidden /> {describeError(preview.error, t)}
        </p>
      )}
      <div className={`preview-stage bg-${background}`}>
        {preview.status === 'starting' && (
          <div className="preview-starting">
            <Loader2 size={18} className="spin" aria-hidden />{' '}
            {t(preview.framework === 'blazor' ? 'preview.startingBlazor' : 'preview.starting')}
          </div>
        )}
        {preview.status === 'idle' && !preview.error && (
          <p className="faint preview-idle">
            {t(preview.framework === 'blazor' ? 'preview.idleBlazor' : 'preview.idle', {
              name: component?.name ?? '',
            })}
          </p>
        )}
        {preview.url && (
          <div className="preview-device" style={width ? { width } : undefined}>
            <iframe
              ref={frame}
              key={preview.revision}
              title={t('preview.frame', { name: component?.name ?? '' })}
              className="preview-frame"
              sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"
              {...(previewSimulated
                ? {
                    srcDoc: simulatedPage(
                      component?.name ?? '',
                      preview.framework ?? 'react',
                      background,
                    ),
                  }
                : { src: preview.url })}
            />
          </div>
        )}
      </div>
      {preview.pageErrors.length > 0 && (
        <ul className="preview-page-errors" role="alert">
          {preview.pageErrors.map((message, i) => (
            <li key={i}>{message}</li>
          ))}
        </ul>
      )}
      <div className="preview-bottom">
        <div className="preview-props">
          <div className="preview-section-title">
            {t('preview.props')}
            <label className="preview-live" data-tip={t('preview.liveTip')}>
              <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} />
              <Zap size={12} aria-hidden /> {t('preview.live')}
            </label>
            {!live && (
              <button type="button" className="btn small" disabled={!parsed.value} onClick={send}>
                {t('preview.apply')}
              </button>
            )}
          </div>
          <textarea
            className={`input preview-props-text${parsed.error ? ' invalid' : ''}`}
            spellCheck={false}
            value={propsText}
            aria-label={t('preview.props')}
            aria-invalid={!!parsed.error}
            onChange={(e) => store.setProps(tabId, e.target.value)}
          />
          {parsed.error && <span className="preview-json-error">{parsed.error}</span>}
          <span className="faint preview-hint">{t('preview.actionHint')}</span>
        </div>
        <div className="preview-actions">
          <div className="preview-section-title">
            {t('preview.actions')}
            {preview.actions.length > 0 && (
              <button
                type="button"
                className="preview-clear"
                onClick={() => store.clearActions(tabId)}
              >
                {t('preview.clear')}
              </button>
            )}
          </div>
          {preview.actions.length === 0 ? (
            <p className="faint">{t('preview.noAction')}</p>
          ) : (
            <ol className="preview-action-list">
              {preview.actions.map((a, i) => (
                <li key={`${a.at}-${i}`}>
                  <code>{a.name}</code>
                  <span className="faint">{JSON.stringify(a.args)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}

/** The page of the demo engine (no Vite): the component's name and props, as a mock render. */
function simulatedPage(name: string, framework: string, background: Background): string {
  const dark = background === 'dark';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{font:14px system-ui,sans-serif;margin:0;padding:16px;color:${dark ? '#eee' : '#222'}}
.card{border:1px solid ${dark ? '#444' : '#ddd'};border-radius:10px;padding:14px;box-shadow:0 2px 8px #0002}
h2{margin:0 0 8px;font-size:18px}li{padding:4px 0;cursor:pointer}li:hover{text-decoration:underline}
small{opacity:.6}
</style></head><body><div class="card"><h2 id="t">${name}</h2><ul id="l"></ul><small>${framework} · simulated (demo)</small></div>
<script>
let props = {};
function render(){ document.getElementById('t').textContent = props.title || ${JSON.stringify(name)};
 const list = Array.isArray(props.orders) ? props.orders : Array.isArray(props.reports) ? props.reports : Array.isArray(props.items) ? props.items : [];
 document.getElementById('l').innerHTML = '';
 list.forEach((item, i) => { const li = document.createElement('li'); li.textContent = typeof item === 'object' ? (item.name || item.title || JSON.stringify(item)) : String(item);
  li.onclick = () => { const action = Object.keys(props).find((k) => props[k] === 'action'); if (action) parent.postMessage({ type: '${MESSAGES.action}', name: action, args: [item] }, '*'); };
  document.getElementById('l').appendChild(li); }); }
addEventListener('message', (e) => { if (e.data && e.data.type === '${MESSAGES.props}') { props = e.data.props || {}; render(); } });
parent.postMessage({ type: '${MESSAGES.ready}' }, '*');
</script></body></html>`;
}
