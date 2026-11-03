import type { {{name}} } from './{{name|kebab}}';

/** Passes everything to the wrapped `{{name}}`; subclasses add their part. */
export abstract class {{name}}Decorator implements {{name}} {
  constructor(protected readonly inner: {{name}}) {}

  read(): string {
    return this.inner.read();
  }

  write(data: string): void {
    this.inner.write(data);
  }
}
