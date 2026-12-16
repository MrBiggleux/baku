import { describe, expect, it } from 'vitest';
import { pathParts } from './pathParts';

describe('path parts', () => {
  it('splits the name from its folder with the path’s separator', () => {
    expect(pathParts('C:\\src\\Shop\\Order.cs')).toEqual({
      name: 'Order.cs',
      folder: 'C:\\src\\Shop',
    });
    expect(pathParts('/home/me/shop/Order.cs')).toEqual({
      name: 'Order.cs',
      folder: '/home/me/shop',
    });
    // At the root, the folder keeps its separator.
    expect(pathParts('C:\\Order.cs')).toEqual({ name: 'Order.cs', folder: 'C:\\' });
    expect(pathParts('/Order.cs')).toEqual({ name: 'Order.cs', folder: '/' });
    expect(pathParts('Order.cs')).toEqual({ name: 'Order.cs', folder: '' });
  });
});
