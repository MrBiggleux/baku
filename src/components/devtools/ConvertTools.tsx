// Small converters: word case (each line of a list at once) and number bases (with the signed
// and unsigned values of 8 to 64-bit integers, as a debugger's memory shows them).
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import {
  BASES,
  CASES,
  convertCase,
  integerForms,
  parseInteger,
  type Base,
} from '../../lib/devtools/encode';
import { Segmented } from '../ui';
import { Status, TextPane, ValueRow } from './parts';
import { useToolInput } from './toolInput';

export function CaseTool() {
  const t = useT();
  const [input, setInput] = useState('');
  useToolInput('case', (given) => setInput(given.text ?? ''));
  return (
    <div className="dt-tool">
      <div className="dt-short">
        <TextPane
          label={t('devtools.input')}
          value={input}
          onChange={setInput}
          placeholder="order_line id, OrderLineId, order-line-id…"
        />
      </div>
      <div className="dt-values">
        {CASES.map((c) => (
          <ValueRow
            key={c}
            label={t(`devtools.case.cases.${c}`)}
            value={input ? convertCase(input, c) : ''}
          />
        ))}
      </div>
    </div>
  );
}

export function BasesTool() {
  const t = useT();
  const [input, setInput] = useState('255');
  const [base, setBase] = useState<Base>(10);
  useToolInput('bases', (given) => setInput(given.text?.trim() ?? ''));
  const value = useMemo(() => {
    try {
      return input.trim() ? parseInteger(input, base) : null;
    } catch {
      return 'invalid' as const;
    }
  }, [input, base]);
  const forms = value !== null && value !== 'invalid' ? integerForms(value) : null;

  return (
    <div className="dt-tool">
      <div className="dt-row">
        <label className="field-label" htmlFor="dt-number">
          {t('devtools.bases.number')}
        </label>
        <input
          id="dt-number"
          className="input mono dt-grow-input"
          value={input}
          spellCheck={false}
          aria-invalid={value === 'invalid'}
          placeholder="255, 0xFF, 0b1111_1111"
          onChange={(e) => setInput(e.target.value)}
        />
        <Segmented<'2' | '8' | '10' | '16'>
          aria-label={t('devtools.bases.base')}
          value={String(base) as '2' | '8' | '10' | '16'}
          onChange={(b) => setBase(Number(b) as Base)}
          options={BASES.map((b) => ({
            value: String(b) as '2' | '8' | '10' | '16',
            label: t(`devtools.bases.names.b${b}`),
          }))}
        />
      </div>
      {value === 'invalid' ? (
        <Status ok={false}>{t('devtools.bases.invalid', { base })}</Status>
      ) : forms ? (
        <>
          <div className="dt-values">
            {BASES.map((b) => (
              <ValueRow key={b} label={t(`devtools.bases.names.b${b}`)} value={forms[b]} />
            ))}
          </div>
          <div className="dt-groups">
            <table>
              <thead>
                <tr>
                  <th>{t('devtools.bases.width')}</th>
                  <th>{t('devtools.bases.signed')}</th>
                  <th>{t('devtools.bases.unsigned')}</th>
                  <th>{t('devtools.bases.hex')}</th>
                </tr>
              </thead>
              <tbody>
                {([8, 16, 32, 64] as const).map((bits) => {
                  const w = forms.widths[bits];
                  const types = {
                    8: ['sbyte', 'byte'],
                    16: ['short', 'ushort'],
                    32: ['int', 'uint'],
                    64: ['long', 'ulong'],
                  }[bits];
                  return (
                    <tr key={bits} className={w.fits ? '' : 'faint'}>
                      <td>
                        {bits} bits <span className="faint mono">({types.join(' / ')})</span>
                      </td>
                      <td className="mono">
                        {w.fits ? String(w.signed) : t('devtools.bases.overflow')}
                      </td>
                      <td className="mono">{w.fits ? String(w.unsigned) : '—'}</td>
                      <td className="mono">
                        {w.fits
                          ? `0x${w.unsigned
                              .toString(16)
                              .toUpperCase()
                              .padStart(bits / 4, '0')}`
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <Status ok={null}>{t('devtools.bases.empty')}</Status>
      )}
    </div>
  );
}
