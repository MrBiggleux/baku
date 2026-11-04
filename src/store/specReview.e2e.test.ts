// End to end in demo mode (issue #64): a spec coverage review of Contoso.Shop. The built-in
// Confluence plugin (its real bundle, run in process) offers the spec page through `aiContext`;
// the page is picked as a context chip; the review runs on the branch's diff against
// origin/main with the simulated provider (demoSpecReview.ts): requirements, a search for
// evidence, mixed verdicts with `file:line` places checked against the files; then the export
// and a comment posted on the page through the plugin.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { backend } from '../lib/backend';
import { pageComments } from '../lib/backend/demoConnectors';
import { documentChip } from '../lib/ai/context';
import { setEditorPortLoader } from '../lib/ai/editorPort';
import { commentMarkdown, countVerdicts, reviewMarkdown } from '../lib/ai/specReview';
import { commentAiContext, fetchAiContext, searchAiContext } from '../plugins/aiContext';
import { inProcessWorker } from '../plugins/inProcessWorker';
import { refresh, setWorkerFactory, stopPlugin } from '../plugins/manager';
import { useAiSettings } from './aiSettings';
import { itemsOf, useAiChat } from './aiChat';
import { useWorkspace } from './workspace';

const SHOP = '/demo/contoso-shop/Contoso.Shop.sln';
const tabId = () => useWorkspace.getState().activeId;
const PLUGIN = 'baku.confluence';

const labels = {
  title: 'Spec coverage review',
  requirement: 'Requirement',
  status: 'Status',
  evidence: 'Evidence',
  suggestion: 'Suggestion',
  statuses: { covered: 'Covered', partial: 'Partial', missing: 'Missing', unclear: 'Unclear' },
  scope: 'Scope',
  sources: 'Sources',
  summary: 'Summary',
  limits: 'Presence, not correctness.',
  notReviewed: 'Unclear',
};

describe('spec coverage review in demo mode', () => {
  beforeAll(async () => {
    setEditorPortLoader(null);
    setWorkerFactory(inProcessWorker);
    await useWorkspace.getState().open(SHOP);
    await backend.plugins.setEnabled(PLUGIN, null, true, true);
    await refresh();
    useAiSettings.setState({ enabled: true, provider: 'anthropic', redact: true });
    useAiChat.getState().ensure(tabId());
  });
  afterAll(async () => {
    useAiSettings.setState({ enabled: false });
    await stopPlugin(PLUGIN);
    await backend.plugins.setEnabled(PLUGIN, null, false, false);
  });

  it('offers the Confluence spec page, fetched only when picked', async () => {
    const found = await searchAiContext(PLUGIN, 'pages', 'Orders paging');
    expect(found[0]).toMatchObject({
      id: 'contoso-wiki/9006',
      title: 'Orders paging (SHOP-142)',
      icon: 'file',
    });
    const byUrl = await searchAiContext(
      PLUGIN,
      'pages',
      'https://contoso.atlassian.net/wiki/spaces/ENG/pages/9006',
    );
    expect(byUrl.map((i) => i.id)).toEqual(['contoso-wiki/9006']);
    const doc = await fetchAiContext(PLUGIN, 'pages', found[0].id);
    expect(doc.markdown).toContain('X-Total-Count');
    expect(doc.size).toBe(doc.markdown.length);
    // A provider the plugin does not declare is refused by the host.
    await expect(searchAiContext(PLUGIN, 'issues', '')).rejects.toMatchObject({
      code: 'plugin-denied',
    });
  });

  it('reviews the branch against origin/main with mixed verdicts', async () => {
    const doc = await fetchAiContext(PLUGIN, 'pages', 'contoso-wiki/9006');
    const chip = documentChip({
      pluginId: PLUGIN,
      provider: 'pages',
      item: 'contoso-wiki/9006',
      source: 'Confluence page',
      title: doc.title,
      url: doc.url,
      markdown: doc.markdown,
      size: doc.size,
      canComment: true,
    });
    useAiChat.getState().addChip(tabId(), chip);
    await useAiChat.getState().reviewSpec(tabId(), [chip], { kind: 'diff' });
    const items = itemsOf(tabId());
    expect(items.map((i) => i.kind)).toEqual(['user', 'review']);
    expect(items[0]).toMatchObject({
      chips: [{ kind: 'document', title: 'Confluence page: Orders paging (SHOP-142)' }],
    });
    const card = items[1];
    if (card.kind !== 'review') throw new Error('review expected');
    const { review } = card;
    expect(review.status).toBe('done');
    expect(review.scope).toEqual({
      kind: 'diff',
      base: 'origin/main',
      files: [
        'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
        'src/shop-web/src/app/orders/orders.service.ts',
      ],
    });
    expect(review.requirements.map((r) => [r.id, r.kind])).toEqual([
      ['R1', 'requirement'],
      ['R2', 'requirement'],
      ['R3', 'requirement'],
      ['R4', 'requirement'],
      ['R5', 'acceptance'],
      ['R6', 'acceptance'],
      ['R7', 'table'],
    ]);
    expect(countVerdicts(review)).toEqual({ covered: 3, partial: 1, missing: 2, unclear: 1 });
    expect(review.verdicts.R1.evidence[0]).toMatchObject({
      path: 'src/Contoso.Shop.Api/Controllers/OrdersController.cs',
      line: 19,
    });
    expect(card.progress).toMatchObject({ phase: 'done' });
    // The document chip went with the review; the composer is free again.
    expect(useAiChat.getState().tabs[tabId()]?.manual).toEqual([]);
    expect(useAiChat.getState().tabs[tabId()]?.busy).toBe(false);

    const markdown = reviewMarkdown(review, labels);
    expect(markdown).toContain('| R2 | The response carries the total number');
    expect(markdown).toContain('`src/Contoso.Shop.Api/Controllers/OrdersController.cs:19-22`');
  }, 30_000);

  it('posts the review as a comment on the page through the plugin', async () => {
    const card = itemsOf(tabId()).find((i) => i.kind === 'review');
    if (card?.kind !== 'review') throw new Error('review expected');
    const target = card.review.documents[0].comment!;
    expect(target).toEqual({ pluginId: PLUGIN, provider: 'pages', item: 'contoso-wiki/9006' });
    const done = await commentAiContext(
      target.pluginId,
      target.provider,
      target.item,
      commentMarkdown(card.review, labels),
    );
    expect(done?.url).toMatch(/pages\/9006\?focusedCommentId=/);
    expect(pageComments['9006'][0]).toContain('## Spec coverage review');
  });

  it('stops on a branch without a base, with a coded error', async () => {
    const doc = await fetchAiContext(PLUGIN, 'pages', 'contoso-wiki/9006');
    const chip = documentChip({
      pluginId: PLUGIN,
      provider: 'pages',
      item: 'contoso-wiki/9006',
      source: 'Confluence page',
      title: doc.title,
      markdown: doc.markdown,
      size: doc.size,
      canComment: true,
    });
    useAiChat.getState().newChat(tabId());
    await useAiChat.getState().reviewSpec(tabId(), [chip], { kind: 'diff', base: 'origin/nope' });
    const card = itemsOf(tabId()).find((i) => i.kind === 'review');
    expect(card?.kind === 'review' && card.review).toMatchObject({
      status: 'failed',
      error: { code: 'specReviewBase', subject: 'origin/nope' },
    });
  }, 30_000);
});
