import type { {{name}}, {{name}}Kind } from './{{name|kebab}}';
{{#each kinds}}
import { {{this}}{{name}} } from './{{this|kebab}}-{{name|kebab}}';
{{/each}}

const CREATORS: Record<{{name}}Kind, () => {{name}}> = {
{{#each kinds}}
  '{{this|kebab}}': () => new {{this}}{{name}}(),
{{/each}}
};

/** The {{name|lower}} of a kind. */
export class {{name}}Factory {
  create(kind: {{name}}Kind): {{name}} {
    return CREATORS[kind]();
  }
}
