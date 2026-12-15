// Demo engine: the notes (baku_core::notes), kept in the browser's storage so that they survive
// a reload as they survive a restart of Baku.
import type { NoteFile } from '../types';

const STORAGE_KEY = 'baku.demo.notes';

interface Stored {
  text: string;
  modifiedMs: number;
}

function readAll(): Record<string, Stored> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, Stored>) : {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, Stored>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Full or blocked storage: the demo simply forgets.
  }
}

const checkId = (id: string) => {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw { code: 'invalid-name', subject: id };
};

/** First line with a letter or a digit, else the first non-empty one (`baku_core::notes::preview`). */
export function notePreview(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l);
  const line = lines.find((l) => /[\p{L}\p{N}]/u.test(l)) ?? lines[0] ?? '';
  const chars = [...line];
  return chars.length > 80 ? `${chars.slice(0, 80).join('')}…` : line;
}

export const demoNotes = {
  async list(): Promise<NoteFile[]> {
    return Object.entries(readAll())
      .map(([id, note]) => ({
        id,
        size: new TextEncoder().encode(note.text).length,
        modifiedMs: note.modifiedMs,
        preview: notePreview(note.text),
      }))
      .sort((a, b) => b.modifiedMs - a.modifiedMs || a.id.localeCompare(b.id));
  },
  async read(id: string): Promise<string> {
    checkId(id);
    return readAll()[id]?.text ?? '';
  },
  async write(id: string, text: string): Promise<void> {
    checkId(id);
    const all = readAll();
    all[id] = { text, modifiedMs: Date.now() };
    writeAll(all);
  },
  async remove(id: string): Promise<void> {
    checkId(id);
    const all = readAll();
    delete all[id];
    writeAll(all);
  },
};
