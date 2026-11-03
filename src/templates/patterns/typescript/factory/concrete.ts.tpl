import type { {{name}} } from './{{name|kebab}}';

export class {{item}}{{name}} implements {{name}} {
  readonly sent: string[] = [];

  send(message: string): void {
    // TODO: send it by {{item|lower}}.
    this.sent.push(message);
  }
}
