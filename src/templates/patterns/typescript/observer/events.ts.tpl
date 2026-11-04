{{#if angular}}
import { Injectable, OnDestroy } from '@angular/core';
{{/if}}
import { Observable, Subject } from 'rxjs';
import { filter } from 'rxjs/operators';

/** What can happen, one type per kind. */
export type {{name}}Event =
{{#each events}}
  | { type: '{{this|kebab}}'; at: Date }{{#if @last}};{{/if}}
{{/each}}

export type {{name}}EventType = {{name}}Event['type'];

/** Publishes the {{name|lower}} events; subscribers pick the kinds they want with `on`. */
{{#if angular}}
@Injectable({ providedIn: 'root' })
export class {{name}}Events implements OnDestroy {
{{else}}
export class {{name}}Events {
{{/if}}
  private readonly subject = new Subject<{{name}}Event>();

  readonly events$: Observable<{{name}}Event> = this.subject.asObservable();

  emit(event: {{name}}Event): void {
    this.subject.next(event);
  }

  on<T extends {{name}}EventType>(type: T): Observable<Extract<{{name}}Event, { type: T }>> {
    return this.events$.pipe(
      filter((event): event is Extract<{{name}}Event, { type: T }> => event.type === type),
    );
  }

{{#if angular}}
  ngOnDestroy(): void {
    this.subject.complete();
  }
{{else}}
  complete(): void {
    this.subject.complete();
  }
{{/if}}
}
