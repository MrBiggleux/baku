/** What the application expects. */
export interface {{target}} {
  pay(amount: number): Promise<boolean>;
}
