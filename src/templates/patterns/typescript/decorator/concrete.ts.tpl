import { {{name}}Decorator } from './{{name|kebab}}-decorator';

export class {{item}}{{name}} extends {{name}}Decorator {
  override read(): string {
    // TODO: undo the {{item|lower}} of what is read.
    return super.read();
  }

  override write(data: string): void {
    // TODO: apply the {{item|lower}} before writing.
    super.write(data);
  }
}
