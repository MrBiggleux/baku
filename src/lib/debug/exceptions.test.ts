import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXCEPTIONS,
  allState,
  exceptionConfigFor,
  exceptionGroups,
  isTypeName,
  stateOf,
  validExceptions,
  withTypes,
  type ExceptionSettings,
} from './exceptions';

const settings = (patch: Partial<ExceptionSettings> = {}): ExceptionSettings => ({
  ...DEFAULT_EXCEPTIONS,
  ...patch,
});

describe('exception settings', () => {
  it('completes the settings of an older version', () => {
    expect(validExceptions({ thrown: true, userUnhandled: false })).toEqual({
      ...DEFAULT_EXCEPTIONS,
      thrown: true,
      userUnhandled: false,
      // They applied to JavaScript too.
      jsCaught: true,
      jsUncaught: false,
    });
    expect(validExceptions(null)).toEqual(DEFAULT_EXCEPTIONS);
    // An override equal to the default is dropped; junk is ignored.
    expect(
      validExceptions({ thrown: false, types: { 'System.A': false, 'System.B': true, x: 1 } })
        .types,
    ).toEqual({ 'System.B': true });
  });

  it('gives netcoredbg its filters and the types as a condition', () => {
    expect(exceptionConfigFor(settings(), 'dotnet')).toEqual({
      filters: ['user-unhandled'],
      options: [],
    });
    expect(exceptionConfigFor(settings({ thrown: true }), 'dotnet')).toEqual({
      filters: ['user-unhandled', 'all'],
      options: [],
    });
    // Some types only: `all` with them as its condition (checked against netcoredbg 3.2).
    const some = settings({
      types: { 'System.InvalidOperationException': true, 'System.FormatException': true },
    });
    expect(exceptionConfigFor(some, 'dotnet')).toEqual({
      filters: ['user-unhandled'],
      options: [
        { filterId: 'all', condition: 'System.FormatException, System.InvalidOperationException' },
      ],
    });
    // Every type but some: a negated condition.
    const allBut = settings({
      thrown: true,
      userUnhandled: false,
      types: { 'System.OperationCanceledException': false },
    });
    expect(exceptionConfigFor(allBut, 'dotnet')).toEqual({
      filters: [],
      options: [{ filterId: 'all', condition: '!System.OperationCanceledException' }],
    });
  });

  it('gives js-debug its filters, with the condition when there is one', () => {
    expect(exceptionConfigFor(settings(), 'node')).toEqual({ filters: ['uncaught'], options: [] });
    expect(
      exceptionConfigFor(
        settings({ jsCaught: true, jsCondition: ' error.name == "MyError" ' }),
        'chrome',
      ),
    ).toEqual({
      filters: [],
      options: [
        { filterId: 'all', condition: 'error.name == "MyError"' },
        { filterId: 'uncaught', condition: 'error.name == "MyError"' },
      ],
    });
  });

  it('lists the types by namespace, with the user’s, filtered', () => {
    const groups = exceptionGroups(['Contoso.Shop.OrderRejectedException']);
    expect(groups[0].namespace).toBe('Contoso.Shop');
    expect(groups.find((g) => g.namespace === 'System.IO')?.types).toContain(
      'System.IO.FileNotFoundException',
    );
    expect(exceptionGroups([], 'notfound').map((g) => g.namespace)).toEqual(
      ['System.IO', 'System.Collections.Generic'].sort(),
    );
    expect(isTypeName('Contoso.Shop.OrderRejectedException')).toBe(true);
    expect(isTypeName('Not a type')).toBe(false);
  });

  it('checks types, namespaces and everything', () => {
    let s = settings();
    const io = ['System.IO.IOException', 'System.IO.FileNotFoundException'];
    s = { ...s, ...withTypes(s, io.slice(0, 1), true) };
    expect(stateOf(s, io)).toBe('mixed');
    expect(allState(s)).toBe('mixed');
    s = { ...s, ...withTypes(s, io, false) };
    // Back to the default: no override left.
    expect(s.types).toEqual({});
    expect(allState(s)).toBe(false);
    expect(stateOf({ ...s, thrown: true }, io)).toBe(true);
  });
});
