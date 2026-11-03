{{#if angular}}
import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
{{/if}}
export class {{item}}{{#if angular}}{{serviceType}}{{else}}Service{{/if}} {
  async execute(): Promise<void> {
    // TODO: the {{item|lower}} step.
  }
}
