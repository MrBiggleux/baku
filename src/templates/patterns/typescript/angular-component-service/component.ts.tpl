import { Component{{#if inject}}, inject{{/if}}{{#if !signals}}, OnInit{{/if}} } from '@angular/core';
{{#if angularVersion < 17 && standalone}}
import { {{#if signals}}NgFor{{else}}AsyncPipe, NgFor{{/if}} } from '@angular/common';
{{/if}}
import { {{name}}Data{{serviceType}} } from './{{name|kebab}}-data{{serviceSuffix}}';

@Component({
  selector: '{{prefix}}-{{name|kebab}}',
{{#if standaloneProperty}}
  {{standaloneProperty}}
{{/if}}
{{#if standalone}}
  imports: [{{#if angularVersion < 17}}{{#if signals}}NgFor{{else}}AsyncPipe, NgFor{{/if}}{{/if}}],
{{/if}}
  templateUrl: './{{name|kebab}}{{componentSuffix}}.html',
{{#if angularVersion >= 17}}
  styleUrl: './{{name|kebab}}{{componentSuffix}}.{{style}}',
{{else}}
  styleUrls: ['./{{name|kebab}}{{componentSuffix}}.{{style}}'],
{{/if}}
})
export class {{name}}{{componentType}}{{#if !signals}} implements OnInit{{/if}} {
{{#if inject}}
  protected readonly data = inject({{name}}Data{{serviceType}});
{{else}}
  constructor(protected readonly data: {{name}}Data{{serviceType}}) {}
{{/if}}
{{#if signals}}

  constructor() {
    this.data.load();
  }
{{else}}

  ngOnInit(): void {
    this.data.load();
  }
{{/if}}
}
