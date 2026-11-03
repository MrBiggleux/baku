import type { {{target}} } from './{{target|kebab}}';
import type { {{adaptee}} } from './{{adaptee|kebab}}';

/** Presents a `{{adaptee}}` as a `{{target}}`. */
export class {{adaptee}}Adapter implements {{target}} {
  constructor(private readonly adaptee: {{adaptee}}) {}

  pay(amount: number): Promise<boolean> {
    return new Promise((resolve) =>
      this.adaptee.makePayment(Math.round(amount * 100), (status) => resolve(status === 0)),
    );
  }
}
