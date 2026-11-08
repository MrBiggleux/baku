// Helpers of the developer toolbox's tools (no components here, so that Fast Refresh keeps the
// state of the component files): the input a tool is opened with, copying, error positions.
import { useRef, useState } from 'react';
import { notify } from '../../store/toasts';
import { useDevTools, type DevToolId, type DevToolInput } from '../../store/devTools';

/**
 * Calls `apply` with the input the tool was opened with, once per opening (the selection of
 * the editor, a file of the explorer).
 *
 * React tip: state adjusted while rendering (the "previous value" pattern) rather than in an
 * effect, so the tool never shows its old text for a frame.
 */
export function useToolInput(tool: DevToolId, apply: (input: DevToolInput) => void) {
  const given = useDevTools((s) => s.inputs[tool]);
  const [taken, setTaken] = useState(0);
  if (given && given.opening > taken) {
    setTaken(given.opening);
    apply(given.input);
  }
}

export async function copyText(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    notify.flash(done);
  } catch (error) {
    notify.error(done, error);
  }
}

/** Selects a position of a text area and scrolls to it (an error's line and column). */
export function revealOffset(area: HTMLTextAreaElement | null, offset: number) {
  if (!area) return;
  area.focus();
  area.setSelectionRange(offset, Math.min(offset + 1, area.value.length));
  // Scroll the line into view: the ratio of the lines before it.
  const line = area.value.slice(0, offset).split('\n').length - 1;
  const lines = area.value.split('\n').length;
  area.scrollTop = Math.max(0, (area.scrollHeight * line) / lines - area.clientHeight / 2);
}

/** A ref to a text area, typed for TextPane. */
export const useArea = () => useRef<HTMLTextAreaElement>(null);
