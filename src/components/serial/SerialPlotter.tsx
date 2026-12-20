// Serial Plotter (ADR 0019, E-M2): the numeric lines of a port (`label:value` separated by
// commas, tabs or spaces, as Arduino IDE's plotter reads them) as curves on a shared scale.
// SVG, themed (`--serial-1…6`, each series also with its own dash for who does not tell the
// colours apart), the last 100 to 2 000 samples; the legend shows or hides a series. The table
// of the last values is the keyboard and screen reader alternative.
import { Pause, Play, Table } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import type { Sample } from '../../lib/serial/lines';
import { Segmented } from '../ui';

const WINDOWS = ['100', '500', '2000'] as const;
type Window = (typeof WINDOWS)[number];
const DASHES = ['', '6 3', '2 3', '10 3 2 3', '1 4', '12 4'];
const PAD = { left: 52, right: 12, top: 10, bottom: 18 };

/** A round step for about `count` ticks between `min` and `max`. */
function niceStep(min: number, max: number, count: number) {
  const raw = (max - min) / count || 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power;
}

const format = (value: number) =>
  Math.abs(value) >= 10_000 || (Math.abs(value) < 0.01 && value !== 0)
    ? value.toExponential(1)
    : String(Math.round(value * 100) / 100);

interface Props {
  samples: readonly Sample[];
  labels: readonly string[];
  /** Changes with the samples (the buffer is mutable). */
  version: number;
}

export function SerialPlotter({ samples, labels, version }: Props) {
  const t = useT();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [window, setWindow] = useState<Window>('500');
  const [paused, setPaused] = useState<{ samples: Sample[] } | null>(null);
  const [table, setTable] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 600, height: 200 });
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({
        width: Math.max(160, entry.contentRect.width),
        height: Math.max(80, entry.contentRect.height),
      }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // React tip: `version` is read so the component re-renders with the buffer; the paused copy
  // freezes what is drawn while the board keeps printing.
  void version;
  const shown = (paused?.samples ?? samples).slice(-Number(window));
  const series = labels.filter((label) => !hidden.has(label));
  let min = Infinity;
  let max = -Infinity;
  for (const sample of shown)
    for (const label of series) {
      const value = sample.values[label];
      if (value === undefined) continue;
      if (value < min) min = value;
      if (value > max) max = value;
    }
  if (!Number.isFinite(min)) {
    min = 0;
    max = 1;
  }
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const step = niceStep(min, max, 4);
  const low = Math.floor(min / step) * step;
  const high = Math.ceil(max / step) * step;
  const width = size.width;
  const height = size.height;
  const plotW = width - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  // Until the window is full, the samples are stretched over the width; then it scrolls.
  const span = Math.max(1, shown.length - 1);
  const x = (i: number) => PAD.left + (i / span) * plotW;
  const y = (v: number) => PAD.top + plotH - ((v - low) / (high - low)) * plotH;
  const ticks: number[] = [];
  for (let v = low; v <= high + step / 2; v += step) ticks.push(v);
  const last = shown.at(-1);

  const path = (label: string) => {
    let d = '';
    let pen = false;
    shown.forEach((sample, i) => {
      const value = sample.values[label];
      if (value === undefined) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(value).toFixed(1)}`;
      pen = true;
    });
    return d;
  };

  return (
    <div className="serial-plotter">
      <div className="serial-plotter-bar">
        <div className="serial-legend" role="group" aria-label={t('serial.plot.series')}>
          {labels.map((label, i) => (
            <button
              key={label}
              type="button"
              className={`serial-legend-item${hidden.has(label) ? ' off' : ''}`}
              aria-pressed={!hidden.has(label)}
              data-tip={t(hidden.has(label) ? 'serial.plot.show' : 'serial.plot.hide', { label })}
              onClick={() => {
                const next = new Set(hidden);
                if (next.has(label)) next.delete(label);
                else next.add(label);
                setHidden(next);
              }}
            >
              <svg width="18" height="8" aria-hidden>
                <line
                  x1="0"
                  y1="4"
                  x2="18"
                  y2="4"
                  className={`serial-series s${i % 6}`}
                  strokeDasharray={DASHES[i % DASHES.length]}
                />
              </svg>
              <span>{label}</span>
              {last?.values[label] !== undefined && (
                <span className="serial-legend-value">{format(last.values[label])}</span>
              )}
            </button>
          ))}
        </div>
        <span className="grow" />
        <Segmented<Window>
          value={window}
          onChange={setWindow}
          aria-label={t('serial.plot.window')}
          options={WINDOWS.map((w) => ({ value: w, label: w }))}
        />
        <button
          type="button"
          className={`icon-btn small${paused ? ' active' : ''}`}
          aria-pressed={!!paused}
          aria-label={t(paused ? 'serial.plot.resume' : 'serial.plot.pause')}
          data-tip={t(paused ? 'serial.plot.resume' : 'serial.plot.pause')}
          onClick={() => setPaused(paused ? null : { samples: samples.slice() })}
        >
          {paused ? <Play size={14} /> : <Pause size={14} />}
        </button>
        <button
          type="button"
          className={`icon-btn small${table ? ' active' : ''}`}
          aria-pressed={table}
          aria-label={t('serial.plot.table')}
          data-tip={t('serial.plot.table')}
          onClick={() => setTable(!table)}
        >
          <Table size={14} />
        </button>
      </div>
      {!labels.length ? (
        <p className="serial-plot-empty faint">{t('serial.plot.empty')}</p>
      ) : table ? (
        <div
          className="serial-plot-table"
          tabIndex={0}
          role="region"
          aria-label={t('serial.plot.table')}
        >
          <table>
            <thead>
              <tr>
                <th scope="col">{t('serial.plot.time')}</th>
                {labels.map((label) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown
                .slice(-50)
                .reverse()
                .map((sample, i) => (
                  <tr key={`${sample.at}-${i}`}>
                    <td>{new Date(sample.at).toLocaleTimeString()}</td>
                    {labels.map((label) => (
                      <td key={label}>
                        {sample.values[label] === undefined ? '' : format(sample.values[label])}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={box} className="serial-plot-area">
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={t('serial.plot.summary', {
              count: shown.length,
              series: series.join(', '),
            })}
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  className="serial-grid"
                  x1={PAD.left}
                  x2={width - PAD.right}
                  y1={y(tick)}
                  y2={y(tick)}
                />
                <text className="serial-axis" x={PAD.left - 6} y={y(tick) + 4} textAnchor="end">
                  {format(tick)}
                </text>
              </g>
            ))}
            {labels.map((label, i) =>
              hidden.has(label) ? null : (
                <path
                  key={label}
                  d={path(label)}
                  className={`serial-series s${i % 6}`}
                  strokeDasharray={DASHES[i % DASHES.length]}
                />
              ),
            )}
          </svg>
        </div>
      )}
    </div>
  );
}
