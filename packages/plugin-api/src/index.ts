// `@baku/plugin-api`: types and worker client of Baku's plugin API (ADR 0010). Authoring guide
// and reference: docs/plugins.md. Versioned with semver (`API_VERSION`): a minor version only
// adds; a plugin asks for a range in `engines.api` of its manifest.
import type { PluginDefinition } from './api';
import { API_VERSION } from './protocol';

export type * from './api';
export type * from './manifest';
export * from './data';
export * from './protocol';
export { BLOCKED_GLOBALS, bootWorker, type BootOptions, type WorkerScope } from './worker';

/**
 * Declares the plugin (its entry module calls it once):
 *
 * ```js
 * import { definePlugin } from '@baku/plugin-api';
 * export default definePlugin({
 *   activate(baku) {
 *     baku.commands.register('greet', () => baku.window.showMessage('info', 'Hello'));
 *   },
 * });
 * ```
 *
 * Without a bundler, the worker also offers it as a global: `definePlugin({ activate… })`.
 */
export function definePlugin(definition: PluginDefinition): PluginDefinition {
  const declared = { apiVersion: API_VERSION, ...definition };
  const global = (globalThis as { definePlugin?: (d: PluginDefinition) => PluginDefinition })
    .definePlugin;
  if (typeof global === 'function' && global !== definePlugin) global(declared);
  return declared;
}
