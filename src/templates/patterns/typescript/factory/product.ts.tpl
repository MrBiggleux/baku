export interface {{name}} {
  send(message: string): void;
}

export type {{name}}Kind = {{#each kinds}}'{{this|kebab}}'{{#if !@last}} | {{/if}}{{/each}};
