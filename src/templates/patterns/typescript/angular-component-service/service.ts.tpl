{{#if signals}}
import { Injectable, signal } from '@angular/core';
{{else}}
import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
{{/if}}

export interface {{name}}Item {
  id: string;
  label: string;
}

/** The data of `{{name}}{{componentType}}`. */
@Injectable({ providedIn: 'root' })
export class {{name}}Data{{serviceType}} {
{{#if signals}}
  private readonly list = signal<{{name}}Item[]>([]);
  readonly items = this.list.asReadonly();

  load(): void {
    // TODO: read them (HttpClient, a store…).
    this.list.set([]);
  }
{{else}}
  private readonly list = new BehaviorSubject<{{name}}Item[]>([]);
  readonly items$ = this.list.asObservable();

  load(): void {
    // TODO: read them (HttpClient, a store…).
    this.list.next([]);
  }
{{/if}}
}
