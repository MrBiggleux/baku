/** One way of computing it; `key` chooses it. */
export interface {{name}}Strategy {
  readonly key: string;
  execute(amount: number): number;
}
