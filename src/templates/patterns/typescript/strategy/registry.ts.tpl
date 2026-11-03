import type { {{name}}Strategy } from './{{name|kebab}}-strategy';
{{#each strategies}}
import { {{this}}{{name}}Strategy } from './{{this|kebab}}-{{name|kebab}}-strategy';
{{/each}}

/** The strategies by key. */
export class {{name}}Strategies {
  private readonly byKey = new Map<string, {{name}}Strategy>();

  constructor(
    strategies: readonly {{name}}Strategy[] = [{{#each strategies}}new {{this}}{{name}}Strategy(){{#if !@last}}, {{/if}}{{/each}}],
  ) {
    for (const strategy of strategies) this.byKey.set(strategy.key, strategy);
  }

  get keys(): string[] {
    return [...this.byKey.keys()];
  }

  get(key: string): {{name}}Strategy {
    const strategy = this.byKey.get(key);
    if (!strategy) throw new Error(`No {{name|lower}} strategy "${key}".`);
    return strategy;
  }
}
