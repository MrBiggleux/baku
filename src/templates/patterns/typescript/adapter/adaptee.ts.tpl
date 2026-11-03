/** An existing API with another shape (cents, a callback with a status code). */
export class {{adaptee}} {
  makePayment(amountInCents: number, done: (status: number) => void): void {
    done(amountInCents > 0 ? 0 : 1);
  }
}
