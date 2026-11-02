import { invoke } from '@tauri-apps/api/core';
import type { AppInfo } from '../types';
import type { Backend } from './index';

/**
 * Rust engine through the Tauri commands (`src-tauri/src/commands.rs`). Tauri converts
 * camelCase argument names into snake_case on the Rust side. Failures are structured errors
 * `{ code, subject?, detail? }` (`baku_core::Error`).
 */
export const tauriBackend: Backend = {
  appInfo: () => invoke<AppInfo>('app_info'),
};
