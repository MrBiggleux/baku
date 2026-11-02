import { describe, expect, it } from 'vitest';
import { freeName, isInside, movedPath, parentOf, validateName } from './fileOps';

describe('file operations', () => {
  it('checks names for every system', () => {
    for (const ok of ['Order.cs', '.gitignore', 'app.component.ts', 'Orders (2)', 'é ü'])
      expect(validateName(ok), ok).toBeNull();
    expect(validateName('')).toBe('empty');
    expect(validateName('  ')).toBe('empty');
    expect(validateName('..')).toBe('empty');
    for (const bad of ['a/b', 'a\\b', 'a:b', 'a*', 'a?', 'a"b', '<a>', 'a|b', 'a\tb'])
      expect(validateName(bad), bad).toBe('chars');
    expect(validateName('a.')).toBe('trailing');
    expect(validateName('a ')).toBe('trailing');
    for (const bad of ['CON', 'nul.txt', 'Com1.cs', 'LPT9'])
      expect(validateName(bad)).toBe('reserved');
    expect(validateName('CONSOLE.cs')).toBeNull();
  });

  it('refuses a taken name, except a change of case of the renamed entry', () => {
    const siblings = ['Order.cs', 'Product.cs'];
    expect(validateName('order.cs', siblings)).toBe('exists');
    expect(validateName('order.cs', siblings, 'Order.cs')).toBeNull();
    expect(validateName('Product.cs', siblings, 'Order.cs')).toBe('exists');
    expect(validateName('Customer.cs', siblings)).toBeNull();
  });

  it('finds free names as the engine does', () => {
    const taken = new Set(['Order.cs', 'Order (2).cs', '.gitignore', 'v1.2']);
    expect(freeName('New.cs', taken)).toBe('New.cs');
    expect(freeName('Order.cs', taken)).toBe('Order (3).cs');
    expect(freeName('Order (2).cs', taken)).toBe('Order (3).cs');
    expect(freeName('.gitignore', taken)).toBe('.gitignore (2)');
    expect(freeName('v1.2', taken, true)).toBe('v1.2 (2)');
  });

  it('follows the paths of a renamed or moved entry', () => {
    expect(movedPath('src/A.cs', 'src/A.cs', 'src/B.cs')).toBe('src/B.cs');
    expect(movedPath('src/Orders/A.cs', 'src/Orders', 'lib/Orders')).toBe('lib/Orders/A.cs');
    expect(movedPath('src/OrdersX/A.cs', 'src/Orders', 'lib/Orders')).toBeNull();
    expect(parentOf('src/A/B.cs')).toBe('src/A');
    expect(parentOf('B.cs')).toBe('');
    expect(isInside('src/A/B.cs', 'src/A')).toBe(true);
    expect(isInside('src/AB/B.cs', 'src/A')).toBe(false);
    expect(isInside('x', '')).toBe(true);
  });
});
