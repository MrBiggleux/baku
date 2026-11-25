// Whether the WF3 conversion dialog was ever opened (ADR 0020): read by the shell's `Wf3Host` at
// start-up, set by the WF3 store when the panel or a workflow opens the dialog. The store itself
// stays out of the start-up chunk.
import { create } from 'zustand';

export const useWf3Dialog = create<{ loaded: boolean }>()(() => ({ loaded: false }));
