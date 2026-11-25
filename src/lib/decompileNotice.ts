// The notice of the first decompilation (ADR 0015): the user is responsible for the right to
// decompile a third-party assembly. Asked once, remembered in the languages settings (shared
// with Roslyn's decompiled sources, editor/lsp.ts), before the assembly explorer or a debugger
// frame without source decompiles anything.
import { t, type MessageKey } from '../i18n';
import { useLanguages } from '../store/languages';
import { askConfirm } from './confirm';

/** Accepted already, or accepted now; `false`: the user declined (nothing is decompiled). */
export async function decompileAccepted(message: MessageKey): Promise<boolean> {
  if (useLanguages.getState().decompileNoticeAccepted) return true;
  const ok = await askConfirm({
    title: t('decompiled.notice.title'),
    message: t(message),
    confirmLabel: t('decompiled.notice.confirm'),
  });
  if (ok) useLanguages.getState().set({ decompileNoticeAccepted: true });
  return ok;
}
