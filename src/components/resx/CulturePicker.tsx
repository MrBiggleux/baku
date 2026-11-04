// "Add a culture" of the `.resx` editor (issue #62): a culture name typed or chosen among the
// usual ones (`fr`, `sr-Latn`, `de-CH`…), checked as a culture .NET knows and not taken yet.
import { useMemo, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import { isCultureName } from '../../lib/resx/resx';
import { Combobox } from '../Select';
import { Modal } from '../Modal';
import { cultureLabel } from './culture';

/** Cultures suggested first (the user can type any other). */
const COMMON = [
  'ar',
  'cs',
  'da',
  'de',
  'de-AT',
  'de-CH',
  'el',
  'en',
  'en-GB',
  'en-US',
  'es',
  'es-MX',
  'fi',
  'fr',
  'fr-BE',
  'fr-CA',
  'fr-CH',
  'he',
  'hr',
  'hu',
  'it',
  'ja',
  'ko',
  'nb',
  'nl',
  'pl',
  'pt',
  'pt-BR',
  'ro',
  'ru',
  'sk',
  'sl',
  'sr-Cyrl',
  'sr-Latn',
  'sv',
  'tr',
  'uk',
  'zh-Hans',
  'zh-Hant',
];

export function CulturePicker({
  taken,
  onPick,
  onClose,
}: {
  taken: readonly string[];
  onPick: (culture: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [value, setValue] = useState('');
  const suggestions = useMemo(
    () =>
      COMMON.filter((c) => !taken.some((x) => x.toLowerCase() === c.toLowerCase())).map((c) =>
        cultureLabel(c, locale, t),
      ),
    [taken, locale, t],
  );
  // A suggestion is `fr — French`: its code is the part before the dash.
  const culture = value.split(' — ')[0].trim();
  const error = !culture
    ? null
    : !isCultureName(culture)
      ? t('resx.culture.invalid', { name: culture })
      : taken.some((c) => c.toLowerCase() === culture.toLowerCase())
        ? t('resx.culture.taken', { name: culture })
        : null;
  const submit = () => {
    if (culture && !error) onPick(culture);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('resx.culture.title')}
      width={420}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!culture || !!error}
            onClick={submit}
          >
            {t('resx.culture.add')}
          </button>
        </>
      }
    >
      <form
        className="resx-culture-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="field-label" htmlFor="resx-culture">
          {t('resx.culture.label')}
        </label>
        <Combobox
          id="resx-culture"
          data-autofocus
          value={value}
          onChange={setValue}
          suggestions={suggestions}
          placeholder="fr, sr-Latn, de-CH…"
          aria-invalid={!!error}
        />
        <p className={error ? 'field-error' : 'faint'} role={error ? 'alert' : undefined}>
          {error ?? t('resx.culture.hint')}
        </p>
      </form>
    </Modal>
  );
}
