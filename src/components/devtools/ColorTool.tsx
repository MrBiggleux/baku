// Colour tool: a picker (saturation and value square, hue and alpha sliders, the system's
// eyedropper where the web view has one), the colour in every syntax (CSS, XAML, C#), and its
// WCAG contrast over a background, with the AA / AAA verdicts.
import { CheckCircle2, Pipette, XCircle } from 'lucide-react';
import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useT } from '../../i18n';
import {
  COLOR_FORMATS,
  contrast,
  formatColor,
  hsvToRgb,
  parseColor,
  rgbToHsv,
  toHex,
  type HexOrder,
  type Hsva,
  type Rgba,
} from '../../lib/devtools/color';
import { Segmented } from '../ui';
import { ValueRow } from './parts';
import { useToolInput } from './toolInput';

/** The system's eyedropper (Chromium, so WebView2 on Windows; not WebKit). */
interface EyeDropperApi {
  open(): Promise<{ sRGBHex: string }>;
}
const EyeDropper = (window as unknown as { EyeDropper?: new () => EyeDropperApi }).EyeDropper;

const css = (c: Rgba) => `rgb(${c.r} ${c.g} ${c.b} / ${c.a})`;

export function ColorTool() {
  const t = useT();
  const id = useId();
  const [hsv, setHsv] = useState<Hsva>(() => rgbToHsv({ r: 30, g: 144, b: 255, a: 1 }));
  const [order, setOrder] = useState<HexOrder>('rgba');
  const [typed, setTyped] = useState<string | null>(null);
  const [background, setBackground] = useState('#ffffff');
  const color = hsvToRgb(hsv);

  const set = (c: Rgba) => {
    // A grey keeps the hue it had (the square's position, not the colour's).
    const next = rgbToHsv(c);
    setHsv(next.s === 0 ? { ...next, h: hsv.h } : next);
  };
  useToolInput('color', (given) => {
    const parsed = given.text ? parseColor(given.text) : null;
    if (parsed) {
      set(parsed);
      setTyped(given.text ?? null);
    }
  });

  const onType = (value: string) => {
    setTyped(value);
    const parsed = parseColor(value, order);
    if (parsed) set(parsed);
  };

  // The square: x saturation, y value; dragged with the pointer or moved with the arrows.
  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const s = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    const v = 1 - Math.min(1, Math.max(0, (e.clientY - box.top) / box.height));
    setHsv((h) => ({ ...h, s, v }));
    setTyped(null);
  };
  const onSquareKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.1 : 0.01;
    const move = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    }[e.key];
    if (!move) return;
    e.preventDefault();
    setHsv((h) => ({
      ...h,
      s: Math.min(1, Math.max(0, h.s + move[0])),
      v: Math.min(1, Math.max(0, h.v + move[1])),
    }));
    setTyped(null);
  };

  const bg = parseColor(background) ?? { r: 255, g: 255, b: 255, a: 1 };
  const ratio = contrast(color, bg);
  const verdict = (pass: boolean, label: string) => (
    <span className={`dt-badge ${pass ? 'ok' : 'error'}`}>
      {pass ? <CheckCircle2 size={13} aria-hidden /> : <XCircle size={13} aria-hidden />} {label}
    </span>
  );

  return (
    <div className="dt-tool dt-color">
      <div className="dt-color-picker">
        <div
          className="dt-sv"
          role="slider"
          tabIndex={0}
          aria-label={t('devtools.color.square')}
          aria-valuetext={t('devtools.color.squareValue', {
            s: Math.round(hsv.s * 100),
            v: Math.round(hsv.v * 100),
          })}
          style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            pick(e);
          }}
          onPointerMove={(e) => e.buttons && pick(e)}
          onKeyDown={onSquareKey}
        >
          <span
            className="dt-sv-dot"
            style={{
              left: `${hsv.s * 100}%`,
              top: `${(1 - hsv.v) * 100}%`,
              background: css({ ...color, a: 1 }),
            }}
          />
        </div>
        <label className="dt-slider">
          <span className="field-label">{t('devtools.color.hue')}</span>
          <input
            type="range"
            className="dt-hue"
            min={0}
            max={360}
            value={Math.round(hsv.h)}
            onChange={(e) => {
              setHsv((h) => ({ ...h, h: Number(e.target.value) }));
              setTyped(null);
            }}
          />
        </label>
        <label className="dt-slider">
          <span className="field-label">{t('devtools.color.alpha')}</span>
          <input
            type="range"
            className="dt-alpha"
            min={0}
            max={100}
            value={Math.round(hsv.a * 100)}
            style={{ ['--dt-solid' as string]: css({ ...color, a: 1 }) }}
            onChange={(e) => {
              setHsv((h) => ({ ...h, a: Number(e.target.value) / 100 }));
              setTyped(null);
            }}
          />
        </label>
        <div className="dt-color-row">
          <span className="dt-swatch checker" aria-hidden>
            <span style={{ background: css(color) }} />
          </span>
          {EyeDropper && (
            <button
              type="button"
              className="btn small"
              onClick={() =>
                void new EyeDropper()
                  .open()
                  .then((r) => onType(r.sRGBHex))
                  .catch(() => {})
              }
            >
              <Pipette size={13} aria-hidden />
              {t('devtools.color.eyedropper')}
            </button>
          )}
        </div>
      </div>
      <div className="dt-color-side">
        <div className="dt-row">
          <label className="field-label" htmlFor={`${id}-any`}>
            {t('devtools.color.any')}
          </label>
          <input
            id={`${id}-any`}
            className="input mono dt-grow-input"
            spellCheck={false}
            value={typed ?? toHex(color, order)}
            aria-invalid={typed !== null && !parseColor(typed, order)}
            placeholder="#1e90ff, rgb(30 144 255), dodgerblue, #FF1E90FF"
            onChange={(e) => onType(e.target.value)}
          />
          <Segmented<HexOrder>
            aria-label={t('devtools.color.hexOrder')}
            value={order}
            onChange={setOrder}
            options={[
              { value: 'rgba', label: 'CSS', title: '#RRGGBBAA' },
              { value: 'argb', label: 'XAML', title: '#AARRGGBB' },
            ]}
          />
        </div>
        <div className="dt-values">
          {COLOR_FORMATS.map((f) => {
            const value = formatColor(color, f);
            return value === null ? null : (
              <ValueRow key={f} label={t(`devtools.color.formats.${f}`)} value={value} />
            );
          })}
        </div>
        <h4 className="dt-subtitle">{t('devtools.color.contrast')}</h4>
        <div className="dt-row">
          <label className="field-label" htmlFor={`${id}-bg`}>
            {t('devtools.color.background')}
          </label>
          <input
            id={`${id}-bg`}
            className="input mono dt-grow-input"
            value={background}
            spellCheck={false}
            aria-invalid={!parseColor(background)}
            onChange={(e) => setBackground(e.target.value)}
          />
        </div>
        <div className="dt-contrast">
          <span className="dt-contrast-sample" style={{ color: css(color), background: css(bg) }}>
            {t('devtools.color.sample')}
          </span>
          <div className="dt-contrast-result">
            <strong>{ratio.ratio} : 1</strong>
            <div className="dt-badges">
              {verdict(ratio.aa, t('devtools.color.aa'))}
              {verdict(ratio.aaLarge, t('devtools.color.aaLarge'))}
              {verdict(ratio.aaa, t('devtools.color.aaa'))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
