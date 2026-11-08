// Banner of a document of an assembly (issue #78, ADR 0015): where its text comes from
// ("Decompiled from System.Console.dll 8.0.0.0 with ICSharpCode.Decompiler", metadata, source
// embedded in the PDB, or downloaded by SourceLink), read-only; and, for decompiled code, the
// original source by SourceLink. A download needs the user's consent each time unless they turned
// it on in the settings (opt-in, decision 12); the engine only fetches from well-known hosts.
import { Bug, FileCode2 } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { askConfirmOption } from '../../lib/confirm';
import {
  assemblyFileName,
  declarationOf,
  decompiledLocation,
  type DocumentOrigin,
} from '../../lib/decompiled';
import { fileName } from '../../lib/editorActions';
import { openLocation } from '../../lib/navigation';
import { useLanguages } from '../../store/languages';
import { notify } from '../../store/toasts';

export function DecompiledBanner({
  tabId,
  root,
  origin,
}: {
  tabId: string;
  root: string;
  origin: DocumentOrigin;
}) {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const kind = origin.kind ?? 'decompiled';
  const assembly =
    [assemblyFileName(origin), origin.version].filter(Boolean).join(' ') ||
    t('decompiled.unknownAssembly');
  const host = origin.url ? new URL(origin.url).host : '';
  const text = t(`decompiled.banner.${kind}`, {
    assembly,
    decompiler: origin.decompiler || t('decompiled.decompiler'),
    host,
  });
  // The original of decompiled code or of its metadata, when the PDB may say where it is (not
  // the one Baku generated: it names no original).
  const { assembly: name, file, typeName } = origin;
  const canFetch =
    (kind === 'decompiled' || kind === 'metadata') &&
    !origin.debuggable &&
    !!name &&
    !!file &&
    !!typeName;

  const openOriginal = async () => {
    if (!name || !file || !typeName || busy) return;
    setBusy(t('decompiled.looking'));
    try {
      const { documents } = await backend.decompiled.sourceLinkDocuments(tabId, root, {
        assembly: name,
        file,
        typeName,
      });
      const source = documents.find((d) => d.allowed && d.url) ?? documents[0];
      if (!source?.url || !source.allowed)
        throw { code: 'source-host-denied', subject: source?.host ?? '' };
      if (!useLanguages.getState().sourceLinkDownloads) {
        const answer = await askConfirmOption({
          title: t('decompiled.ask.title'),
          message: t('decompiled.ask.message', {
            name: fileName(source.name.replace(/\\/g, '/')),
            host: source.host ?? '',
            assembly,
            url: source.url,
          }),
          confirmLabel: t('decompiled.ask.confirm'),
          option: t('decompiled.ask.always'),
        });
        if (!answer.ok) return;
        if (answer.option) useLanguages.getState().set({ sourceLinkDownloads: true });
      }
      setBusy(t('decompiled.downloading', { name: fileName(source.name.replace(/\\/g, '/')) }));
      const cached = await backend.decompiled.sourceLinkFetch(source.url, source.name, origin);
      const original = await backend.decompiled.read(cached);
      const at = declarationOf(original.text, typeName);
      openLocation(tabId, decompiledLocation(cached), at.line, at.column);
    } catch (error) {
      notify.error(t('decompiled.failed'), error);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="editor-banner editor-decompiled" role="status">
      <span className="grow">
        {text}
        {origin.debuggable && (
          <span className="decompiled-debuggable">
            <Bug size={13} aria-hidden />
            {t('decompiled.debuggable')}
          </span>
        )}
      </span>
      {busy && <span className="faint">{busy}</span>}
      {canFetch && (
        <button
          type="button"
          className="btn small"
          data-tip={t('decompiled.originalTip')}
          disabled={!!busy}
          onClick={() => void openOriginal()}
        >
          <FileCode2 size={13} aria-hidden />
          {t('decompiled.original')}
        </button>
      )}
    </div>
  );
}
