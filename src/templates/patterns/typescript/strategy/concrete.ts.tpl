import type { {{name}}Strategy } from './{{name|kebab}}-strategy';

export class {{item}}{{name}}Strategy implements {{name}}Strategy {
  readonly key = '{{item|kebab}}';

  execute(amount: number): number {
    // TODO: the {{item|lower}} way.
    return amount;
  }
}
