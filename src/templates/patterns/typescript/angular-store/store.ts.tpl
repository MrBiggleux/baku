{{#if signals}}
import { computed, Injectable, signal } from '@angular/core';
{{else}}
import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
{{/if}}

export interface {{name}} {
  id: string;
  label: string;
}

interface {{name}}State {
  items: {{name}}[];
  loading: boolean;
  error: string | null;
}

const INITIAL: {{name}}State = { items: [], loading: false, error: null };

/** The {{name|lower}} state: read it from the {{#if signals}}signals{{else}}observables{{/if}}, change it with the methods. */
@Injectable({ providedIn: 'root' })
export class {{name}}Store{{serviceType}} {
{{#if signals}}
  private readonly state = signal<{{name}}State>(INITIAL);

  readonly items = computed(() => this.state().items);
  readonly loading = computed(() => this.state().loading);
  readonly error = computed(() => this.state().error);
  readonly count = computed(() => this.state().items.length);

  add(item: {{name}}): void {
    this.state.update((s) => ({ ...s, items: [...s.items, item] }));
  }

  remove(id: string): void {
    this.state.update((s) => ({ ...s, items: s.items.filter((i) => i.id !== id) }));
  }

  setLoading(loading: boolean): void {
    this.state.update((s) => ({ ...s, loading }));
  }

  setError(error: string | null): void {
    this.state.update((s) => ({ ...s, error, loading: false }));
  }
{{else}}
  private readonly state = new BehaviorSubject<{{name}}State>(INITIAL);

  readonly items: Observable<{{name}}[]> = this.state.pipe(map((s) => s.items));
  readonly loading: Observable<boolean> = this.state.pipe(map((s) => s.loading));
  readonly error: Observable<string | null> = this.state.pipe(map((s) => s.error));
  readonly count: Observable<number> = this.state.pipe(map((s) => s.items.length));

  add(item: {{name}}): void {
    this.patch({ items: [...this.state.value.items, item] });
  }

  remove(id: string): void {
    this.patch({ items: this.state.value.items.filter((i) => i.id !== id) });
  }

  setLoading(loading: boolean): void {
    this.patch({ loading });
  }

  setError(error: string | null): void {
    this.patch({ error, loading: false });
  }

  private patch(change: Partial<{{name}}State>): void {
    this.state.next({ ...this.state.value, ...change });
  }
{{/if}}
}
