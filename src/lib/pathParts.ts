// Parts of an absolute path as the tab menu copies them (pure, tested): the file name and its
// folder, with the path's own separator (`\` on Windows, `/` elsewhere).

/** File name and folder of an absolute path (`folder` without a trailing separator). */
export function pathParts(path: string): { name: string; folder: string } {
  const trimmed = path.replace(/[\\/]+$/, '');
  const at = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (at < 0) return { name: trimmed, folder: '' };
  // The root keeps its separator (`/`, `C:\`).
  const folder = trimmed.slice(0, at);
  return {
    name: trimmed.slice(at + 1),
    folder: folder === '' || /^[A-Za-z]:$/.test(folder) ? trimmed.slice(0, at + 1) : folder,
  };
}
