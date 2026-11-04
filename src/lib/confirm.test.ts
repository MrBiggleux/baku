// From Inkoi d5ddf2a `src/bestiaire/confirm.test.ts`; differences: English.
import { describe, expect, it } from 'vitest';
import { answer, askConfirm, useConfirmations } from './confirm';

const request = { title: 'Delete?', confirmLabel: 'Delete', danger: true };

describe('askConfirm', () => {
  it('resolves with the answer, then the window closes', async () => {
    const response = askConfirm(request);
    expect(useConfirmations.getState().pending?.title).toBe('Delete?');
    answer(true);
    await expect(response).resolves.toBe(true);
    expect(useConfirmations.getState().pending).toBeNull();
    // The text stays shown during the closing animation.
    expect(useConfirmations.getState().shown?.title).toBe('Delete?');
  });

  it('a new request cancels the previous one', async () => {
    const first = askConfirm(request);
    const second = askConfirm({ ...request, title: 'Discard?' });
    await expect(first).resolves.toBe(false);
    answer(false);
    await expect(second).resolves.toBe(false);
  });

  it('answering without a pending request does nothing', () => {
    expect(() => answer(true)).not.toThrow();
  });
});
