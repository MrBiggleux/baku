// Settings › Logs (issue #60): network reception of logs (off by default; one switch and port
// per protocol; the loopback only unless "accept other machines"), the size of each stream in
// memory, the state of the ports, examples to send logs, and the path of Loginu's .NET companion.
// From Loginu 6e6cf01 `src/components/settings/NetworkTab.tsx`; differences: English, Baku's
// settings rows, failures coded by the engine (`failures`) instead of the error text, no server
// mode, the companion's path here.
import { useT } from '../../i18n';
import {
  STREAM_SIZES,
  useLogIngest,
  type IngestPrefs,
  type IngestProtocol,
} from '../../store/logIngest';
import { Select } from '../Select';
import { Setting, Switch } from '../ui';
import '../../styles/logs.css';

const PROTOCOLS: IngestProtocol[] = ['http', 'udp', 'syslog', 'otlp'];

/** Port checked when the field is left (1 to 65 535). */
function PortInput({
  value,
  label,
  onChange,
}: {
  value: number;
  label: string;
  onChange: (port: number) => void;
}) {
  return (
    <input
      key={value}
      className="input port-input"
      type="number"
      min={1}
      max={65535}
      aria-label={label}
      defaultValue={value}
      onBlur={(e) => {
        const port = Math.round(Number(e.target.value));
        if (port >= 1 && port <= 65535 && port !== value) onChange(port);
        else e.target.value = String(value);
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

export function LogSettings() {
  const t = useT();
  const prefs = useLogIngest((s) => s.prefs);
  const status = useLogIngest((s) => s.status);
  const error = useLogIngest((s) => s.error);
  const set = (patch: Partial<IngestPrefs>) => useLogIngest.getState().setPrefs(patch);
  const listening = [
    status?.http && `HTTP ${status.http}`,
    status?.udp && `UDP ${status.udp}`,
    status?.syslog && `Syslog ${status.syslog}`,
    status?.otlp && `OTLP ${status.otlp}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const host = 'localhost';
  const http = `http://${host}:${prefs.ports.http}`;
  const otlp = `http://${host}:${prefs.ports.otlp}`;

  return (
    <div className="settings-section">
      <h3>{t('logs.network.title')}</h3>
      <p className="faint">{t('logs.network.hint')}</p>
      <Setting title={t('logs.network.enable')} desc={t('logs.network.enableHint')}>
        <Switch
          label={t('logs.network.enable')}
          on={prefs.enabled}
          onChange={(enabled) => set({ enabled })}
        />
      </Setting>
      <p className={`log-ingest-status${listening ? ' on' : ''}`} role="status">
        <span className="log-live-dot" aria-hidden />
        {!prefs.enabled
          ? t('logs.network.stateOff')
          : listening
            ? t('logs.network.listening', { addresses: listening })
            : t('logs.network.noProtocol')}
      </p>
      {(status?.failures ?? []).map((f) => (
        <p key={`${f.protocol}${f.address}`} className="output-notice error" role="alert">
          {t(
            f.inUse
              ? 'logs.network.inUse'
              : f.denied
                ? 'logs.network.denied'
                : 'logs.network.failed',
            {
              protocol: f.protocol.toUpperCase(),
              address: f.address,
            },
          )}
          <span className="faint"> ({f.detail})</span>
        </p>
      ))}
      {error != null && (
        <p className="output-notice error" role="alert">
          {t('logs.network.applyFailed')}
        </p>
      )}
      {PROTOCOLS.map((protocol) => (
        <Setting
          key={protocol}
          title={t(`logs.network.${protocol}`)}
          desc={t(`logs.network.${protocol}Hint`)}
        >
          <div className="setting-controls">
            <PortInput
              value={prefs.ports[protocol]}
              label={t('logs.network.port', { protocol: t(`logs.network.${protocol}`) })}
              onChange={(port) => set({ ports: { ...prefs.ports, [protocol]: port } })}
            />
            <Switch
              label={t(`logs.network.${protocol}`)}
              on={prefs.on[protocol]}
              disabled={!prefs.enabled}
              onChange={(on) => set({ on: { ...prefs.on, [protocol]: on } })}
            />
          </div>
        </Setting>
      ))}
      <Setting title={t('logs.network.remote')} desc={t('logs.network.remoteHint')}>
        <Switch
          label={t('logs.network.remote')}
          on={prefs.network}
          onChange={(network) => set({ network })}
        />
      </Setting>
      <Setting title={t('logs.network.buffer')} desc={t('logs.network.bufferHint')}>
        <Select
          className="log-buffer"
          aria-label={t('logs.network.buffer')}
          value={String(prefs.maxMb)}
          onChange={(mb) => set({ maxMb: Number(mb) })}
          options={STREAM_SIZES.map((mb) => ({ value: String(mb), label: `${mb} MB` }))}
        />
      </Setting>

      <h3>{t('logs.dotnet.title')}</h3>
      <Setting title={t('logs.dotnet.path')} desc={t('logs.dotnet.pathHint')}>
        <input
          className="input"
          aria-label={t('logs.dotnet.path')}
          placeholder="loginu-dotnet"
          defaultValue={prefs.companionPath}
          onBlur={(e) => {
            if (e.target.value.trim() !== prefs.companionPath)
              set({ companionPath: e.target.value.trim() });
          }}
        />
      </Setting>

      <h3>{t('logs.network.examples')}</h3>
      <pre className="code-sample">{`# curl
curl -X POST "${http}/ingest?source=my-api" \\
  -d '{"@t":"2026-11-03T09:41:02Z","@l":"Warning","@m":"Low stock"}'

// Serilog (Serilog.Sinks.Seq)
.WriteTo.Seq("${http}")

// .NET: OpenTelemetry traces and logs (OpenTelemetry.Exporter.OpenTelemetryProtocol)
builder.Services.AddOpenTelemetry()
    .ConfigureResource(r => r.AddService("my-api"))
    .WithTracing(t => t
        .AddAspNetCoreInstrumentation()
        .AddHttpClientInstrumentation()
        .AddOtlpExporter(o => o.Endpoint = new Uri("${otlp}/v1/traces")))
    .WithLogging(l => l
        .AddOtlpExporter(o => o.Endpoint = new Uri("${otlp}/v1/logs")));

<!-- log4net -->
<appender name="Baku" type="log4net.Appender.UdpAppender">
  <remoteAddress value="127.0.0.1" />
  <remotePort value="${prefs.ports.udp}" />
  <layout type="log4net.Layout.XmlLayoutSchemaLog4j" />
</appender>

# rsyslog: @@ over TCP, @ over UDP
*.* @@127.0.0.1:${prefs.ports.syslog}`}</pre>
    </div>
  );
}
