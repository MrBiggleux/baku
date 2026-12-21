// Exception settings of a workspace (issue #73), as Visual Studio's "Exception Settings": the
// common .NET exception types by namespace, each breaking when thrown or not, types the user
// adds, "user-unhandled" exceptions, and JavaScript's caught and uncaught exceptions with an
// optional condition. Pure functions, tested in exceptions.test.ts.
//
// What the adapters receive (their capabilities, checked against netcoredbg 3.2 and js-debug
// 1.140): neither supports `exceptionOptions`, both support `filterOptions` with a condition.
// - netcoredbg reads the condition of its `all` filter as exception type names, compared
//   exactly (a base type does not catch derived ones): `A, B` breaks on those only, `!A, B` on
//   every type but those; `user-unhandled` stays a plain filter.
// - js-debug reads it as a JavaScript expression over `error` (`error.name == "MyError"`).
import type { DebugType } from '../types';

/** Where the program stops on an exception (saved per workspace by the breakpoints store). */
export interface ExceptionSettings {
  /** .NET: every exception breaks when thrown, unless `types` says otherwise. */
  thrown: boolean;
  /** .NET: exceptions the user's code does not handle (`user-unhandled`). */
  userUnhandled: boolean;
  /** .NET types whose "break when thrown" differs from `thrown` (full name → breaks). */
  types: Record<string, boolean>;
  /** Types the user added to the list. */
  custom: string[];
  /** JavaScript: exceptions caught later (js-debug `all`). */
  jsCaught: boolean;
  /** JavaScript: uncaught exceptions and promise rejections (`uncaught`). */
  jsUncaught: boolean;
  /** JavaScript: condition of both filters (`error.name == "MyError"`); empty: none. */
  jsCondition: string;
}

export const DEFAULT_EXCEPTIONS: ExceptionSettings = {
  thrown: false,
  userUnhandled: true,
  types: {},
  custom: [],
  jsCaught: false,
  jsUncaught: true,
  jsCondition: '',
};

/** Settings saved by an older version (`thrown` / `userUnhandled` for every adapter) completed. */
export function validExceptions(saved: unknown): ExceptionSettings {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<ExceptionSettings>;
  const bool = (value: unknown, fallback: boolean) =>
    typeof value === 'boolean' ? value : fallback;
  const thrown = bool(s.thrown, DEFAULT_EXCEPTIONS.thrown);
  const userUnhandled = bool(s.userUnhandled, DEFAULT_EXCEPTIONS.userUnhandled);
  const types: Record<string, boolean> = {};
  if (s.types && typeof s.types === 'object')
    for (const [name, on] of Object.entries(s.types))
      if (typeof on === 'boolean' && on !== thrown) types[name] = on;
  return {
    thrown,
    userUnhandled,
    types,
    custom: Array.isArray(s.custom) ? s.custom.filter((c) => typeof c === 'string') : [],
    // Before #73, the two settings applied to JavaScript too.
    jsCaught: bool(s.jsCaught, thrown),
    jsUncaught: bool(s.jsUncaught, userUnhandled),
    jsCondition: typeof s.jsCondition === 'string' ? s.jsCondition : '',
  };
}

/** Common .NET exception types, by namespace (the list of the dialog; users add their own). */
export const DOTNET_EXCEPTIONS: Readonly<Record<string, readonly string[]>> = {
  System: [
    'AggregateException',
    'ApplicationException',
    'ArgumentException',
    'ArgumentNullException',
    'ArgumentOutOfRangeException',
    'ArithmeticException',
    'DivideByZeroException',
    'Exception',
    'FormatException',
    'IndexOutOfRangeException',
    'InvalidCastException',
    'InvalidOperationException',
    'NotImplementedException',
    'NotSupportedException',
    'NullReferenceException',
    'ObjectDisposedException',
    'OperationCanceledException',
    'OutOfMemoryException',
    'OverflowException',
    'PlatformNotSupportedException',
    'StackOverflowException',
    'TimeoutException',
    'TypeInitializationException',
    'UnauthorizedAccessException',
  ],
  'System.Collections.Generic': ['KeyNotFoundException'],
  'System.ComponentModel.DataAnnotations': ['ValidationException'],
  'System.Data.Common': ['DbException'],
  'System.IO': [
    'DirectoryNotFoundException',
    'EndOfStreamException',
    'FileLoadException',
    'FileNotFoundException',
    'IOException',
    'PathTooLongException',
  ],
  'System.Net.Http': ['HttpRequestException'],
  'System.Net.Sockets': ['SocketException'],
  'System.Reflection': ['TargetInvocationException'],
  'System.Runtime.InteropServices': ['COMException', 'SEHException'],
  'System.Security': ['SecurityException'],
  'System.Security.Cryptography': ['CryptographicException'],
  'System.Text.Json': ['JsonException'],
  'System.Threading': ['SynchronizationLockException', 'ThreadInterruptedException'],
  'System.Threading.Tasks': ['TaskCanceledException'],
  'System.Xml': ['XmlException'],
  'Microsoft.Data.SqlClient': ['SqlException'],
  'Microsoft.EntityFrameworkCore': ['DbUpdateConcurrencyException', 'DbUpdateException'],
};

/** `System.IO.IOException` → `System.IO`; a name without a dot: no namespace (`''`). */
export const namespaceOf = (name: string) => name.slice(0, Math.max(0, name.lastIndexOf('.')));

/** A valid exception type name (`Contoso.Shop.OrderRejectedException`, generic arity allowed). */
export const isTypeName = (name: string) => /^[A-Za-z_][\w`]*(\.[A-Za-z_][\w`]*)*$/.test(name);

/** Does a .NET type break when thrown? */
export const breaksOnThrow = (settings: ExceptionSettings, name: string) =>
  settings.types[name] ?? settings.thrown;

/** A namespace of the dialog and its types (full names). */
export interface ExceptionGroup {
  namespace: string;
  types: string[];
}

/**
 * The dialog's list: the common types and the user's, by namespace (sorted), filtered by a
 * text found anywhere in the full name (case ignored).
 */
export function exceptionGroups(custom: readonly string[], query = ''): ExceptionGroup[] {
  const all = new Set<string>();
  for (const [namespace, names] of Object.entries(DOTNET_EXCEPTIONS))
    for (const name of names) all.add(`${namespace}.${name}`);
  for (const name of custom) all.add(name);
  const needle = query.trim().toLowerCase();
  const groups = new Map<string, string[]>();
  for (const name of all) {
    if (needle && !name.toLowerCase().includes(needle)) continue;
    const namespace = namespaceOf(name);
    groups.set(namespace, [...(groups.get(namespace) ?? []), name]);
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([namespace, types]) => ({ namespace, types: types.sort((a, b) => a.localeCompare(b)) }));
}

/** `types` with `names` set to `on`, without the entries that equal the default (`thrown`). */
export function withTypes(
  settings: ExceptionSettings,
  names: readonly string[],
  on: boolean,
): Pick<ExceptionSettings, 'types'> {
  const types = { ...settings.types };
  for (const name of names) {
    if (on === settings.thrown) delete types[name];
    else types[name] = on;
  }
  return { types };
}

/** State of a check box over several types: all on, all off, or mixed. */
export function stateOf(settings: ExceptionSettings, names: readonly string[]): boolean | 'mixed' {
  const on = names.filter((name) => breaksOnThrow(settings, name)).length;
  return on === 0 ? false : on === names.length ? true : 'mixed';
}

/** State of the "every .NET exception" box: the default, unless some type differs from it. */
export function allState(settings: ExceptionSettings): boolean | 'mixed' {
  return Object.keys(settings.types).length ? 'mixed' : settings.thrown;
}

/** What a session receives: its adapter's filters, and the filters with a condition. */
export interface ExceptionConfig {
  filters: string[];
  options: { filterId: string; condition?: string }[];
}

/** Filters of a session's adapter for the settings (see the top of this file). */
export function exceptionConfigFor(settings: ExceptionSettings, type: DebugType): ExceptionConfig {
  // probe-rs: no exceptions on a microcontroller (a HardFault stops the session by itself).
  if (type === 'arduino') return { filters: [], options: [] };
  if (type !== 'dotnet') {
    const filters = [
      ...(settings.jsCaught ? ['all'] : []),
      ...(settings.jsUncaught ? ['uncaught'] : []),
    ];
    const condition = settings.jsCondition.trim();
    return condition
      ? { filters: [], options: filters.map((filterId) => ({ filterId, condition })) }
      : { filters, options: [] };
  }
  const filters = settings.userUnhandled ? ['user-unhandled'] : [];
  const differing = Object.entries(settings.types)
    .filter(([, on]) => on !== settings.thrown)
    .map(([name]) => name)
    .sort();
  if (!differing.length)
    return { filters: settings.thrown ? [...filters, 'all'] : filters, options: [] };
  const list = differing.join(', ');
  return {
    filters,
    options: [{ filterId: 'all', condition: settings.thrown ? `!${list}` : list }],
  };
}
