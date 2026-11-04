{{#if functionalInterceptors}}
import type { HttpInterceptorFn } from '@angular/common/http';

/** {{item}}: changes the request or the response, then passes on. */
export const {{item|camel}}Interceptor: HttpInterceptorFn = (req, next) => {
  // TODO: what {{item|lower}} does (req.clone({ setHeaders: … }), next(req).pipe(…)).
  return next(req);
};
{{else}}
import { Injectable } from '@angular/core';
import type { HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from '@angular/common/http';
import type { Observable } from 'rxjs';

/** {{item}}: changes the request or the response, then passes on. */
@Injectable()
export class {{item}}Interceptor implements HttpInterceptor {
  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    // TODO: what {{item|lower}} does (req.clone({ setHeaders: … }), next.handle(req).pipe(…)).
    return next.handle(req);
  }
}
{{/if}}
