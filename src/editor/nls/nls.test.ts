/// <reference types="node" />
// Monaco's texts in Baku's languages (issue #44): the Serbian table must match the English
// sources of the installed Monaco (indices change from one version to the next), and the
// French pack must be the one of that version.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { messageTable } from '.';
import { SR_MESSAGES } from './sr';

const MONACO = join(process.cwd(), 'node_modules', 'monaco-editor');
const ESM = join(MONACO, 'esm', 'vs');

/** Value of a JavaScript string literal (quotes included), as Monaco's build writes them. */
function unquote(literal: string): string {
  const body = literal.slice(1, -1);
  return body.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r?\n|.)/g, (_, e) => {
    if (e[0] === 'u' || e[0] === 'x')
      return String.fromCodePoint(parseInt(e.replace(/^u\{?|^x|\}$/g, ''), 16));
    const simple: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
    if (e === '\n' || e === '\r\n') return '';
    return simple[e] ?? (e === '0' ? '\0' : e === 'v' ? '\v' : e);
  });
}

/** English sources of Monaco's messages, by index (`localize(index, "text")` in the ESM build). */
function englishMessages(): Map<number, string> {
  const messages = new Map<number, string>();
  const call = /\blocalize2?\(\s*(\d+),\s*("(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*')/g;
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'lang') walk(path);
      } else if (entry.name.endsWith('.js'))
        for (const [, index, literal] of readFileSync(path, 'utf8').matchAll(call))
          messages.set(Number(index), unquote(literal));
    }
  };
  walk(ESM);
  return messages;
}

const placeholders = (text: string) => (text.match(/\{\d+\}/g) ?? []).sort();
const mnemonics = (text: string) => text.split('&&').length - 1;
const edges = (text: string) => [/^\s*/.exec(text)![0], /\s*$/.exec(text)![0]];

describe('Monaco messages', () => {
  const english = englishMessages();

  it('reads the English sources of the installed Monaco', () => {
    expect(english.size).toBeGreaterThan(1500);
    expect(english.get(SR_MESSAGES[0][0])).toBe(SR_MESSAGES[0][1]);
  });

  it('Serbian: each entry matches the English source at its index', () => {
    const byText = new Map<string, number[]>();
    for (const [index, text] of english) byText.set(text, [...(byText.get(text) ?? []), index]);
    const wrong = SR_MESSAGES.filter(([index, text]) => english.get(index) !== text).map(
      ([index, text]) =>
        `${index}: "${text}" is now "${english.get(index)}"` +
        ` (the text is at ${byText.get(text)?.join(', ') ?? 'no index'})`,
    );
    expect(wrong).toEqual([]);
  });

  it('Serbian: one entry per index, same placeholders, mnemonics and edge spaces', () => {
    const indices = SR_MESSAGES.map(([index]) => index);
    expect(new Set(indices).size).toBe(indices.length);
    expect(indices).toEqual([...indices].sort((a, b) => a - b));
    for (const [index, en, sr] of SR_MESSAGES) {
      expect(sr.trim(), `${index}`).not.toBe('');
      expect(placeholders(sr), `${index}: ${sr}`).toEqual(placeholders(en));
      expect(mnemonics(sr), `${index}: ${sr}`).toBe(mnemonics(en));
      expect(edges(sr), `${index}: "${sr}"`).toEqual(edges(en));
    }
  });

  it('Serbian: the table is sparse, Monaco falls back to English elsewhere', () => {
    const table = messageTable(SR_MESSAGES);
    expect(table[1123]).toBe('Idi na definiciju');
    expect(table.length).toBe(SR_MESSAGES.at(-1)![0] + 1);
    expect(table.filter((m) => typeof m === 'string')).toHaveLength(SR_MESSAGES.length);
  });

  it('French: the pack of the installed Monaco version covers the editor texts', () => {
    const { version } = JSON.parse(readFileSync(join(MONACO, 'package.json'), 'utf8'));
    const pack = readFileSync(join(ESM, 'nls', 'lang', 'fr.js'), 'utf8');
    expect(pack).toContain(`Version: ${version}(`);
    const messages: (string | null)[] = JSON.parse(
      /_VSCODE_NLS_MESSAGES=(\[[\s\S]*\]);/.exec(pack)![1],
    );
    expect(messages.length).toBe(Math.max(...english.keys()) + 1);
    // Every message Baku translates into Serbian (the ones the editor shows) exists in French.
    const missing = SR_MESSAGES.filter(([index]) => typeof messages[index] !== 'string');
    expect(missing.map(([index, en]) => `${index}: ${en}`)).toEqual([]);
  });
});
