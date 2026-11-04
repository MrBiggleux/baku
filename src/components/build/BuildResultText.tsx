import { useT } from '../../i18n';
import type { BuildResult } from '../../store/build';

/** "Build failed · 1 error(s), 2 warning(s) · 4.2 s" (status bar, Error List). */
export function BuildResultText({ result }: { result: BuildResult }) {
  const t = useT();
  const title = t(`build.${result.status}`);
  if (result.status === 'cancelled') return <>{title}</>;
  return (
    <>
      {title} ·{' '}
      {t('build.summary', {
        errors: result.errors,
        warnings: result.warnings,
        duration: (result.durationMs / 1000).toFixed(1),
      })}
    </>
  );
}
