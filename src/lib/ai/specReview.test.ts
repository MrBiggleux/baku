import { describe, expect, it } from 'vitest';
import {
  chunkSpec,
  citedPaths,
  commentMarkdown,
  countVerdicts,
  markdownBlocks,
  numberRequirements,
  parseDiff,
  parseJsonAnswer,
  parseRequirements,
  reviewMarkdown,
  reviewRows,
  reviewTable,
  specExcerpt,
  validateVerdicts,
  type ReviewLabels,
  type SpecReview,
} from './specReview';

const SPEC = `# Orders paging

Paging of the orders.

## Requirements

1. \`GET /api/orders\` takes \`page\` and \`pageSize\` (1 to 100).
2. The response carries an \`X-Total-Count\` header.

| Endpoint | Rule |
| --- | --- |
| \`POST /cancel\` | A shipped order answers \`409\`. |

\`\`\`http
GET /api/orders?page=2

pageSize=50
\`\`\``;

describe('spec chunks', () => {
  it('keeps tables and code fences whole', () => {
    const blocks = markdownBlocks(SPEC);
    expect(blocks).toContain('# Orders paging');
    expect(blocks.find((b) => b.startsWith('| Endpoint'))?.split('\n')).toHaveLength(3);
    expect(blocks.at(-1)).toBe('```http\nGET /api/orders?page=2\n\npageSize=50\n```');
  });

  it('cuts a document on blocks and carries the heading', () => {
    const chunks = chunkSpec(SPEC, 500, 1);
    expect(chunks).toHaveLength(1);
    const small = chunkSpec(`${SPEC}\n\n## Later\n\n${'Text. '.repeat(120)}`, 500);
    expect(small.length).toBeGreaterThan(1);
    expect(small.every((c) => c.text.length <= 500)).toBe(true);
    expect(small.at(-1)?.section).toBe('Later');
    expect(chunks[0].doc).toBe(1);
  });
});

describe('requirement extraction', () => {
  const answer = {
    requirements: [
      {
        text: 'GET /api/orders takes page and pageSize',
        kind: 'requirement',
        section: 'Requirements',
        quote: '`GET /api/orders` takes `page` and `pageSize` (1 to 100).',
      },
      {
        text: 'A shipped order answers 409 on cancel',
        kind: 'table',
        quote: '`POST /cancel` | A shipped order answers `409`.',
      },
    ],
  };

  it('accepts requirements whose quote is in the spec (Markdown marks aside)', () => {
    const parsed = parseRequirements(answer, SPEC);
    expect(parsed.errors).toEqual([]);
    expect(parsed.requirements.map((r) => r.kind)).toEqual(['requirement', 'table']);
    const numbered = numberRequirements(parsed.requirements, 0, 5);
    expect(numbered.map((r) => r.id)).toEqual(['R5', 'R6']);
    expect(numbered[0]).toMatchObject({ section: 'Requirements', doc: 0 });
  });

  it('reports invented quotes, unknown kinds and missing fields for the repair round', () => {
    const parsed = parseRequirements(
      {
        requirements: [
          { text: 'Invented', kind: 'requirement', quote: 'The API is fast.' },
          { text: 'Odd kind', kind: 'wish', quote: 'Paging of the orders.' },
          { kind: 'requirement', quote: 'x' },
        ],
      },
      SPEC,
    );
    expect(parsed.requirements).toEqual([]);
    expect(parsed.errors).toEqual([
      'requirements[0]: "quote" is not in the spec text; copy it verbatim.',
      'requirements[1]: "kind" must be one of requirement, acceptance, table.',
      'requirements[2]: "text" is missing.',
    ]);
    expect(parsed.invalid[0]).toMatchObject({ text: 'Invented', unquoted: true });
    expect(parseRequirements('no json here', SPEC).errors).toEqual([
      '"requirements" must be an array.',
    ]);
  });

  it('reads a JSON answer given as text (a model without tools)', () => {
    expect(parseJsonAnswer('Here:\n```json\n{"requirements": []}\n```')).toEqual({
      requirements: [],
    });
    expect(parseJsonAnswer('{"a": 1} trailing')).toEqual({ a: 1 });
    expect(parseJsonAnswer('{ broken')).toBeNull();
  });
});

describe('verdict validation', () => {
  const lines = (path: string) => ({ 'src/A.cs': 40, 'src/B.ts': 10 })[path] ?? null;

  it('keeps well-formed verdicts with their evidence', () => {
    const checked = validateVerdicts(
      {
        verdicts: [
          {
            id: 'r1',
            status: 'covered',
            evidence: [{ path: './src/A.cs', line: 12, endLine: 99, note: 'List' }],
            explanation: 'List reads both.',
            suggestion: 'Test it.',
          },
          { id: 'R2', status: 'missing', evidence: [], explanation: 'No header.' },
        ],
      },
      ['R1', 'R2'],
      lines,
    );
    expect(checked.errors).toEqual([]);
    expect(checked.verdicts[0]).toEqual({
      id: 'R1',
      status: 'covered',
      evidence: [{ path: 'src/A.cs', line: 12, endLine: 40, note: 'List' }],
      explanation: 'List reads both.',
      suggestion: 'Test it.',
    });
  });

  it('refuses unknown ids, bad statuses, invented places and coverage without evidence', () => {
    const checked = validateVerdicts(
      {
        verdicts: [
          { id: 'R1', status: 'covered', evidence: [], explanation: 'Trust me.' },
          { id: 'R2', status: 'done', evidence: [], explanation: '?' },
          {
            id: 'R3',
            status: 'partial',
            evidence: [{ path: 'src/B.ts', line: 11 }],
            explanation: 'x',
          },
          {
            id: 'R4',
            status: 'partial',
            evidence: [{ path: 'nope.cs', line: 1 }],
            explanation: 'x',
          },
          { id: 'R9', status: 'missing', evidence: [], explanation: 'x' },
        ],
      },
      ['R1', 'R2', 'R3', 'R4', 'R5'],
      lines,
    );
    expect(checked.verdicts).toEqual([]);
    expect(checked.errors).toEqual([
      'R1: a covered requirement needs file:line evidence.',
      'R2: "status" must be one of covered, partial, missing, unclear.',
      'R3: evidence[0]: src/B.ts has 10 lines, not 11.',
      'R4: evidence[0]: nope.cs is not a file of the workspace.',
      'R9: unknown requirement id.',
      'R5: no verdict.',
    ]);
    expect(
      citedPaths({ verdicts: [{ evidence: [{ path: 'a.cs' }, { path: './a.cs' }] }] }),
    ).toEqual(['a.cs']);
  });
});

describe('branch diff', () => {
  it('lists the changed files and their hunks, deleted files left out', () => {
    const diff = [
      'diff --git a/src/A.cs b/src/A.cs',
      '--- a/src/A.cs',
      '+++ b/src/A.cs',
      '@@ -10,4 +10,6 @@ class A',
      '@@ -40 +42 @@',
      'diff --git a/old.txt b/old.txt',
      '--- a/old.txt',
      '+++ /dev/null',
      '@@ -1,2 +0,0 @@',
    ].join('\n');
    expect(parseDiff(diff)).toEqual([
      {
        path: 'src/A.cs',
        hunks: [
          [10, 6],
          [42, 1],
        ],
      },
    ]);
  });
});

describe('review results and exports', () => {
  const review: SpecReview = {
    id: 'r',
    createdAt: 0,
    documents: [{ title: 'Orders paging', source: 'Confluence page', markdown: SPEC }],
    scope: { kind: 'diff', base: 'origin/main', files: ['src/A.cs'] },
    requirements: numberRequirements(
      [
        {
          text: 'Takes page | pageSize',
          kind: 'requirement',
          quote: 'takes `page` and `pageSize`',
        },
        { text: 'X-Total-Count header', kind: 'requirement', quote: 'an `X-Total-Count` header' },
        { text: '409 on cancel', kind: 'table', quote: 'A shipped order answers `409`.' },
      ],
      0,
      1,
    ),
    verdicts: {
      R1: {
        id: 'R1',
        status: 'covered',
        evidence: [{ path: 'src/A.cs', line: 12, endLine: 14 }],
        explanation: 'List reads both.',
      },
      R2: {
        id: 'R2',
        status: 'missing',
        evidence: [],
        explanation: 'No header.',
        suggestion: 'Add it.',
      },
      R3: {
        id: 'R3',
        status: 'partial',
        evidence: [{ path: 'src/A.cs', line: 30 }],
        explanation: 'Only the API.',
      },
    },
    status: 'done',
  };
  const labels: ReviewLabels = {
    title: 'Spec coverage review',
    requirement: 'Requirement',
    status: 'Status',
    evidence: 'Evidence',
    suggestion: 'Suggestion',
    statuses: { covered: 'Covered', partial: 'Partial', missing: 'Missing', unclear: 'Unclear' },
    scope: 'Scope: branch changes against origin/main (1 files)',
    sources: 'Sources: Orders paging (Confluence page)',
    summary: '1 covered, 1 partial, 1 missing, 0 unclear, of 3',
    limits: 'Presence, not correctness.',
    notReviewed: 'Unclear',
  };

  it('counts, filters and sorts the requirements', () => {
    expect(countVerdicts(review)).toEqual({ covered: 1, partial: 1, missing: 1, unclear: 0 });
    expect(reviewRows(review, new Set(), 'status').map((r) => r.id)).toEqual(['R2', 'R3', 'R1']);
    expect(reviewRows(review, new Set(['covered', 'partial']), 'number').map((r) => r.id)).toEqual([
      'R1',
      'R3',
    ]);
  });

  it('finds the spec text of a requirement', () => {
    expect(specExcerpt(SPEC, 'an `X-Total-Count` header')).toBe(
      '## Requirements\n\n1. `GET /api/orders` takes `page` and `pageSize` (1 to 100).\n2. The response carries an `X-Total-Count` header.',
    );
    expect(specExcerpt(SPEC, 'not there')).toBeNull();
  });

  it('exports a Markdown table, the whole review and a comment', () => {
    expect(reviewTable(review, labels)).toBe(
      [
        '| # | Requirement | Status | Evidence | Suggestion |',
        '| --- | --- | --- | --- | --- |',
        '| R1 | Takes page \\| pageSize | Covered | `src/A.cs:12-14` |  |',
        '| R2 | X-Total-Count header | Missing |  | Add it. |',
        '| R3 | 409 on cancel | Partial | `src/A.cs:30` |  |',
      ].join('\n'),
    );
    const markdown = reviewMarkdown(review, labels);
    expect(markdown.startsWith('# Spec coverage review\n\nSources: Orders paging')).toBe(true);
    expect(markdown).toContain('> [!NOTE]\n> Presence, not correctness.');
    expect(markdown).toContain('### R2 · Missing\n\n> an `X-Total-Count` header\n\nNo header.');
    expect(markdown).toContain('- `src/A.cs:12-14`');
    expect(markdown).toContain('**Suggestion.** Add it.');
    const comment = commentMarkdown(review, labels);
    expect(comment.startsWith('## Spec coverage review')).toBe(true);
    expect(comment).not.toContain('###');
    expect(comment.endsWith('_Presence, not correctness._')).toBe(true);
  });
});
