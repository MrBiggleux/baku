// What the forms of the solution windows share (SolutionDialogs.tsx, AddExistingForms.tsx).
import { folderNames } from '../../lib/solutionEdit';
import type { Workspace } from '../../lib/types';
import type { SolutionDialog } from '../../store/projectDialogs';

/** The form the button in the window's footer submits. */
export const FORM_ID = 'solution-dialog-form';

export interface BodyProps {
  dialog: SolutionDialog;
  workspace: Workspace;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  /** Whether the form has something to submit (true by default, "Add existing" tells it). */
  setReady: (ready: boolean) => void;
}

/** Where a folder is: "Root of the solution" or `src / Shared`. */
export const folderLabel = (folder: string, root: string) =>
  folderNames(folder).join(' / ') || root;
