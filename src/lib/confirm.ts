// From Inkoi d5ddf2a `src/bestiaire/confirm.ts` (itself from Gitsune's `ConfirmDialog`);
// differences: English comments, cancel label translated by `ConfirmHost` when not given.
import { create } from 'zustand';

export interface Confirmation {
  title: string;
  message?: string;
  /** Label of the confirming button (an action verb: "Delete", "Discard"…). */
  confirmLabel: string;
  /** Label of the cancelling button (default: "Cancel", translated). */
  cancelLabel?: string;
  /** Destructive action: red button. */
  danger?: boolean;
  /** Label of a checkbox under the message, unticked at first (`askConfirmOption`). */
  option?: string;
}

interface Pending extends Confirmation {
  resolve: (ok: boolean) => void;
}

/** `shown` keeps the last request displayed during the closing animation. */
export const useConfirmations = create<{
  pending: Pending | null;
  shown: Pending | null;
  /** State of the checkbox of the confirmation shown (`option`). */
  checked: boolean;
}>(() => ({
  pending: null,
  shown: null,
  checked: false,
}));

/**
 * Asks for a confirmation in a themed window, with the keyboard (the confirm button has the
 * focus: Enter confirms, Escape cancels), instead of `window.confirm` (drawn by the system,
 * outside the theme, blocking). One at a time: a new request cancels the previous one.
 *
 * ```ts
 * if (await askConfirm({ title: t('…'), confirmLabel: t('…'), danger: true })) remove();
 * ```
 */
export function askConfirm(confirmation: Confirmation): Promise<boolean> {
  return new Promise((resolve) => {
    useConfirmations.getState().pending?.resolve(false);
    const pending = { ...confirmation, resolve };
    useConfirmations.setState({ pending, shown: pending, checked: false });
  });
}

/**
 * A confirmation with a checkbox (`option`, e.g. "Also delete the files"): whether it was
 * confirmed, and whether the box was ticked.
 */
export async function askConfirmOption(
  confirmation: Confirmation & { option: string },
): Promise<{ ok: boolean; option: boolean }> {
  const ok = await askConfirm(confirmation);
  return { ok, option: ok && useConfirmations.getState().checked };
}

/** Answer to the confirmation shown (buttons of `ConfirmHost`). */
export function answer(ok: boolean) {
  const { pending } = useConfirmations.getState();
  if (!pending) return;
  useConfirmations.setState({ pending: null });
  pending.resolve(ok);
}
