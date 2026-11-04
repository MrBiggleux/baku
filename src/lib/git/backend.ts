// Engine calls of the Git integration (issue #75): `backend.git`, implemented by
// src-tauri/src/git.rs (`tauri.ts`) and the simulated repository of the demo (`demoGit.ts`).
// Types only: the engines import this module.
import type { FileBlame, GitEvent, GitInfo, GitStatus, LineChange } from './types';

export interface GitBackend {
  /** Branch, HEAD and ahead / behind of the repository of a root; `null` outside a repository. */
  info(root: string): Promise<GitInfo | null>;
  /** Status of a root (`paths` null), or of some of its paths (a batch of the file watcher). */
  status(root: string, paths: string[] | null): Promise<GitStatus>;
  /** Lines of a document (its editor text) changed against HEAD. */
  lineChanges(root: string, path: string, content: string): Promise<LineChange[]>;
  /** Blame of a document's text. */
  blame(root: string, path: string, content: string): Promise<FileBlame>;
  /** Watches the Git directory of a root (`key`: the main tab); nothing outside a repository. */
  watch(key: string, root: string): Promise<void>;
  unwatch(key: string): Promise<void>;
  /** Changes in the watched Git directories. Returns the function that stops listening. */
  onEvent(listener: (event: GitEvent) => void): () => void;
  /** Whether Gitsune is installed (its `gitsune:` URL scheme is registered). */
  gitsuneInstalled(): Promise<boolean>;
  /** Opens a `gitsune://` link with the system. */
  openGitsune(url: string): Promise<void>;
}
