/*
 * Types of the contract between the UI and the engine (`src/lib/backend/index.ts`). Rust types
 * are serialised in camelCase, enums in kebab-case.
 */

/** Information about the running application (`app_info`). */
export interface AppInfo {
  version: string;
  platform: 'windows' | 'macos' | 'linux' | 'web';
}
