{{#if functionalInterceptors}}
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import type { EnvironmentProviders } from '@angular/core';
{{#each interceptors}}
import { {{this|camel}}Interceptor } from './{{this|kebab}}{{interceptorSuffix}}';
{{/each}}

/** The interceptors, in the order they see a request (the reverse for the response). */
export const HTTP_INTERCEPTOR_CHAIN = [{{#each interceptors}}{{this|camel}}Interceptor{{#if !@last}}, {{/if}}{{/each}}];

/** `providers: [provideHttp()]` in the application configuration. */
export function provideHttp(): EnvironmentProviders {
  return provideHttpClient(withInterceptors(HTTP_INTERCEPTOR_CHAIN));
}
{{else}}
import { HTTP_INTERCEPTORS } from '@angular/common/http';
import type { Provider } from '@angular/core';
{{#each interceptors}}
import { {{this}}Interceptor } from './{{this|kebab}}{{interceptorSuffix}}';
{{/each}}

/** The interceptors, in the order they see a request: `providers: [...HTTP_INTERCEPTOR_PROVIDERS]`. */
export const HTTP_INTERCEPTOR_PROVIDERS: Provider[] = [
{{#each interceptors}}
  { provide: HTTP_INTERCEPTORS, useClass: {{this}}Interceptor, multi: true },
{{/each}}
];
{{/if}}
