// Declarations of the parts of Angular and RxJS the TypeScript templates use (issue #55), for the
// type check of catalogue.test.ts without installing them: same names and signatures as
// @angular/core 20, @angular/common 20 and rxjs 7 (simplified). The generated code was also
// checked once against the real packages (docs/templates.md, "Tests").
export const ANGULAR_STUBS = `
declare module '@angular/core' {
  export interface Type<T> extends Function { new (...args: any[]): T }
  export type ProviderToken<T> = Type<T> | (abstract new (...args: any[]) => T) | InjectionToken<T>;
  export class InjectionToken<T> { constructor(description: string); protected marker: T }
  export function inject<T>(token: ProviderToken<T>): T;
  export interface ComponentOptions {
    selector?: string;
    standalone?: boolean;
    imports?: unknown[];
    templateUrl?: string;
    template?: string;
    styleUrl?: string;
    styleUrls?: string[];
  }
  export function Component(options: ComponentOptions): ClassDecorator;
  export function Injectable(options?: { providedIn?: 'root' | 'platform' | 'any' | null }): ClassDecorator;
  export type Signal<T> = (() => T) & { readonly brand: unique symbol };
  export interface WritableSignal<T> extends Signal<T> {
    set(value: T): void;
    update(updateFn: (value: T) => T): void;
    asReadonly(): Signal<T>;
  }
  export function signal<T>(initialValue: T): WritableSignal<T>;
  export function computed<T>(computation: () => T): Signal<T>;
  export interface OnInit { ngOnInit(): void }
  export interface OnDestroy { ngOnDestroy(): void }
  export type Provider = unknown;
  export interface EnvironmentProviders { readonly brand: unique symbol }
}
declare module '@angular/common' {
  export class NgFor {}
  export class AsyncPipe {}
}
declare module '@angular/common/http' {
  import type { EnvironmentProviders, InjectionToken } from '@angular/core';
  import type { Observable } from 'rxjs';
  export class HttpRequest<T> {
    readonly body: T | null;
    readonly url: string;
    clone(update?: { setHeaders?: Record<string, string> }): HttpRequest<T>;
  }
  export type HttpEvent<T> = { type: number; body?: T };
  export abstract class HttpHandler { abstract handle(req: HttpRequest<any>): Observable<HttpEvent<any>> }
  export type HttpHandlerFn = (req: HttpRequest<unknown>) => Observable<HttpEvent<unknown>>;
  export type HttpInterceptorFn = (req: HttpRequest<unknown>, next: HttpHandlerFn) => Observable<HttpEvent<unknown>>;
  export interface HttpInterceptor {
    intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>>;
  }
  export const HTTP_INTERCEPTORS: InjectionToken<readonly HttpInterceptor[]>;
  export interface HttpFeature { readonly kind: number }
  export function provideHttpClient(...features: HttpFeature[]): EnvironmentProviders;
  export function withInterceptors(interceptors: HttpInterceptorFn[]): HttpFeature;
}
declare module 'rxjs' {
  export interface OperatorFunction<T, R> { (source: Observable<T>): Observable<R> }
  export class Observable<T> {
    pipe(): Observable<T>;
    pipe<A>(op1: OperatorFunction<T, A>): Observable<A>;
    pipe<A, B>(op1: OperatorFunction<T, A>, op2: OperatorFunction<A, B>): Observable<B>;
    subscribe(next?: (value: T) => void): { unsubscribe(): void };
  }
  export class Subject<T> extends Observable<T> {
    next(value: T): void;
    complete(): void;
    asObservable(): Observable<T>;
  }
  export class BehaviorSubject<T> extends Subject<T> {
    constructor(value: T);
    get value(): T;
    getValue(): T;
  }
}
declare module 'rxjs/operators' {
  import type { OperatorFunction } from 'rxjs';
  export function filter<T, S extends T>(predicate: (value: T, index: number) => value is S): OperatorFunction<T, S>;
  export function filter<T>(predicate: (value: T, index: number) => boolean): OperatorFunction<T, T>;
  export function map<T, R>(project: (value: T, index: number) => R): OperatorFunction<T, R>;
}
`;
