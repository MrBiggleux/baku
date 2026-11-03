// Table of the `.resx` editor (issue #62): one row per resource name, one value column per
// culture file (`X.resx`, `X.fr.resx`, `X.sr-Latn.resx`…). Operations are pure and return a new
// table (undo keeps the previous ones); `writeTable` turns a table back into the texts of the
// files that changed (resx.ts keeps their formatting). Tested (resx.test.ts).
import {
  emptyResxLike,
  parseResx,
  writeResx,
  type Resource,
  type ResourceChange,
  type ResourceKind,
  type ResxDocument,
} from './resx';

export interface ResxRow {
  /** Stable id (React keys, selection), never reused in a session. */
  id: number;
  name: string;
  /** Kind of the neutral resource, else of the first culture that has it. */
  kind: ResourceKind;
  /** Comment of the neutral resource. */
  comment: string;
  /** Value per culture column; `undefined`: absent from that file. */
  values: readonly (string | undefined)[];
  /** Name of the resource in each file as read (follows a rename); `undefined`: new there. */
  origins: readonly (string | undefined)[];
  /** Resources as read, per culture (type, linked file, binary data). */
  resources: readonly (Resource | undefined)[];
}

export interface ResxTable {
  /** Cultures of the columns: '' (neutral) first, then the others by name. */
  cultures: readonly string[];
  rows: readonly ResxRow[];
}

/** A file of the table: its culture and its document (`null`: added, not written yet). */
export interface ResxFileState {
  culture: string;
  doc: ResxDocument | null;
}

let nextId = 1;
const newId = () => nextId++;

/** Builds the table of a neutral file and its cultures (`files[0]` is the neutral one). */
export function buildTable(files: readonly ResxFileState[]): ResxTable {
  const cultures = files.map((f) => f.culture);
  const rows: ResxRow[] = [];
  const byName = new Map<string, number>();
  files.forEach((file, column) => {
    for (const resource of file.doc?.resources ?? []) {
      let index = byName.get(resource.name);
      if (index === undefined) {
        index = rows.length;
        byName.set(resource.name, index);
        rows.push({
          id: newId(),
          name: resource.name,
          kind: resource.kind,
          comment: column === 0 ? (resource.comment ?? '') : '',
          values: cultures.map(() => undefined),
          origins: cultures.map(() => undefined),
          resources: cultures.map(() => undefined),
        });
      }
      const row = rows[index];
      const set = <T>(list: readonly T[], value: T) =>
        list.map((v, i) => (i === column ? value : v));
      rows[index] = {
        ...row,
        values: set(row.values, resource.value),
        origins: set(row.origins, resource.name),
        resources: set(row.resources, resource),
      };
    }
  });
  return { cultures, rows };
}

/** Value of a cell is missing: a translation absent or empty while the neutral one exists. */
export function isMissing(row: ResxRow, column: number): boolean {
  if (row.kind !== 'string') return column === 0 && row.values[0] === undefined;
  if (column === 0) return row.values[0] === undefined;
  return !row.values[column] && !!row.values[0];
}

/** The row has a missing cell. */
export const hasMissing = (row: ResxRow, columns: number) =>
  Array.from({ length: columns }, (_, c) => isMissing(row, c)).some(Boolean);

/** Name taken by another row (compared without case, as Visual Studio's designer does). */
export function nameTaken(table: ResxTable, name: string, except?: number): boolean {
  const lower = name.trim().toLowerCase();
  return table.rows.some((r) => r.id !== except && r.name.toLowerCase() === lower);
}

const updateRow = (table: ResxTable, id: number, patch: (row: ResxRow) => ResxRow): ResxTable => ({
  ...table,
  rows: table.rows.map((r) => (r.id === id ? patch(r) : r)),
});

/**
 * Sets a value. An empty translation removes it from its culture file (the neutral value is
 * then used at run time); the neutral value may be empty.
 */
export function setValue(table: ResxTable, id: number, column: number, value: string): ResxTable {
  const stored = column > 0 && value === '' ? undefined : value;
  return updateRow(table, id, (row) =>
    row.values[column] === stored
      ? row
      : { ...row, values: row.values.map((v, i) => (i === column ? stored : v)) },
  );
}

export const setComment = (table: ResxTable, id: number, comment: string): ResxTable =>
  updateRow(table, id, (row) => (row.comment === comment ? row : { ...row, comment }));

/** Renames a key in every culture at once. */
export const renameRow = (table: ResxTable, id: number, name: string): ResxTable =>
  updateRow(table, id, (row) => (row.name === name ? row : { ...row, name }));

/** Removes keys from every culture. */
export function deleteRows(table: ResxTable, ids: ReadonlySet<number>): ResxTable {
  return { ...table, rows: table.rows.filter((r) => !ids.has(r.id)) };
}

/** Adds a string key (empty neutral value) after `after` (else at the end); returns its id. */
export function addRow(
  table: ResxTable,
  name: string,
  after?: number,
): { table: ResxTable; id: number } {
  const id = newId();
  const row: ResxRow = {
    id,
    name,
    kind: 'string',
    comment: '',
    values: table.cultures.map((_, i) => (i === 0 ? '' : undefined)),
    origins: table.cultures.map(() => undefined),
    resources: table.cultures.map(() => undefined),
  };
  const index = after === undefined ? -1 : table.rows.findIndex((r) => r.id === after);
  const rows = [...table.rows];
  rows.splice(index < 0 ? rows.length : index + 1, 0, row);
  return { table: { ...table, rows }, id };
}

/** Adds a culture column (its file is created when saved). */
export function addCulture(table: ResxTable, culture: string): ResxTable {
  const cultures = [...table.cultures, culture];
  const order = cultures
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (a.i === 0 ? -1 : b.i === 0 ? 1 : a.c.localeCompare(b.c, 'en')))
    .map((x) => x.i);
  const pick = <T>(list: readonly T[], fill: T) =>
    order.map((i) => (i < list.length ? list[i] : fill));
  return {
    cultures: order.map((i) => cultures[i]),
    rows: table.rows.map((r) => ({
      ...r,
      values: pick(r.values, undefined),
      origins: pick(r.origins, undefined),
      resources: pick(r.resources, undefined),
    })),
  };
}

/** Fields of a copied row: name, the values of the cultures in column order, the comment. */
export function rowFields(table: ResxTable, row: ResxRow): string[] {
  return [row.name, ...table.cultures.map((_, i) => row.values[i] ?? ''), row.comment];
}

/**
 * Pastes rows (TSV fields, tsv.ts): an existing name gets the pasted values, a new one is
 * added. Columns: name, cultures in column order, then the comment. Non-string resources keep
 * their values. Returns the ids of the pasted rows.
 */
export function pasteRows(
  table: ResxTable,
  records: readonly string[][],
  after?: number,
): { table: ResxTable; ids: number[] } {
  let current = table;
  const ids: number[] = [];
  let anchor = after;
  for (const fields of records) {
    const name = fields[0]?.trim();
    if (!name) continue;
    let row = current.rows.find((r) => r.name.toLowerCase() === name.toLowerCase());
    if (!row) {
      const added = addRow(current, name, anchor);
      current = added.table;
      anchor = added.id;
      row = current.rows.find((r) => r.id === added.id)!;
    }
    ids.push(row.id);
    if (row.kind !== 'string') continue;
    current.cultures.forEach((_, column) => {
      const value = fields[column + 1];
      if (value !== undefined) current = setValue(current, row.id, column, value);
    });
    const comment = fields[current.cultures.length + 1];
    if (comment !== undefined) current = setComment(current, row.id, comment);
  }
  return { table: current, ids };
}

/**
 * Texts of the files to write for a table: `null` for an unchanged file. A file added with
 * `addCulture` starts from the neutral file's header (`emptyResxLike`).
 */
export function writeTable(table: ResxTable, files: readonly ResxFileState[]): (string | null)[] {
  const neutral = files.find((f) => f.culture === '')?.doc;
  return table.cultures.map((culture, column) => {
    const file = files.find((f) => f.culture === culture);
    const doc = file?.doc;
    const changes: ResourceChange[] = [];
    for (const row of table.rows) {
      const value = row.values[column];
      if (value === undefined) continue;
      const own = row.resources[column];
      // A resource new in this file takes the type of the same resource elsewhere.
      const model = own ?? row.resources.find((r) => r);
      changes.push({
        origin: row.origins[column],
        name: row.name,
        value,
        comment: column === 0 ? row.comment : own?.comment,
        type: model?.kind === 'string' ? undefined : model?.type,
        mimetype: model?.mimetype,
      });
    }
    if (!doc) {
      if (!neutral) return null;
      const empty = emptyResxLike(neutral);
      return writeResx(parseResx(empty), changes);
    }
    const text = writeResx(doc, changes);
    return text === doc.text ? null : text;
  });
}
