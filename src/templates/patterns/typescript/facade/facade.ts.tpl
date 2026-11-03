{{#if angular}}
import { Injectable{{#if inject}}, inject{{/if}} } from '@angular/core';
{{/if}}
{{#each subsystems}}
import { {{this}}{{#if angular}}{{serviceType}}{{else}}Service{{/if}} } from './{{this|kebab}}{{#if angular}}{{serviceSuffix}}{{else}}-service{{/if}}';
{{/each}}

/** The {{name|lower}} in one call: the services below, in order. */
{{#if angular}}
@Injectable({ providedIn: 'root' })
{{/if}}
export class {{name}}Facade{{#if angular}}{{serviceType}}{{/if}} {
{{#if angular && inject}}
{{#each subsystems}}
  private readonly {{this|camel}} = inject({{this}}{{serviceType}});
{{/each}}
{{else}}
  constructor(
{{#each subsystems}}
    private readonly {{this|camel}}: {{this}}{{#if angular}}{{serviceType}}{{else}}Service{{/if}},
{{/each}}
  ) {}
{{/if}}

  async run(): Promise<void> {
{{#each subsystems}}
    await this.{{this|camel}}.execute();
{{/each}}
  }
}
