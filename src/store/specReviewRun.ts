// The run of a spec coverage review (issue #64, docs/AI.md), on top of the kit's tool calling:
// the scope (the branch diff against its base by default), the requirements of each spec chunk
// (`record_requirements`), then, per batch, evidence gathered with the chat's read-only tools
// and the verdicts (`record_verdicts`). Each answer is validated (lib/ai/specReview.ts) and gets
// one repair round. Budgets: chunks of the spec, requirements reviewed, tool calls per batch
// and per run. Cancellable between and during requests; what was done is kept. Called by
// store/aiChat.ts, which gives the environment (streams, tools, git).
import {
  replyMessage,
  toolResultsMessage,
  userMessage,
  type AiRequest,
  type Message,
  type Reply,
  type Tool,
  type ToolCall,
  type ToolResult,
} from '@bestiaire/ai';
import {
  BATCH_SIZE,
  BATCH_TOOL_CALLS,
  BUDGET_SPENT,
  EVIDENCE_TOOLS,
  MAX_REQUIREMENTS,
  REQUIREMENTS_TOOL,
  RUN_TOOL_CALLS,
  VERDICTS_TOOL,
  chunkSize,
  chunkSpec,
  citedPaths,
  diffWithin,
  evidencePrompt,
  extractPrompt,
  numberRequirements,
  parseDiff,
  parseRequirements,
  repairPrompt,
  reviewSystem,
  scopeText,
  validateVerdicts,
  type ParsedRequirement,
  type Requirement,
  type ReviewProgress,
  type RequirementVerdict,
  type SpecReview,
} from '../lib/ai/specReview';
import { TOOLS, runTool, type ToolEnv } from '../lib/ai/tools';

/** What the user chose for the scope. */
export type ScopeChoice =
  { kind: 'diff'; base?: string } | { kind: 'solution' } | { kind: 'folder'; path: string };

export interface RunDeps {
  workspace: string;
  /** Tools can be used (not with GitHub Copilot CLI). */
  tools: boolean;
  /** `French`… (explanations and suggestions). */
  language: string;
  /** Characters of the provider's input budget. */
  inputBudget: number;
  env: ToolEnv;
  /** One request (cancelled by the user's Stop: the reply says `cancelled`). */
  stream(request: AiRequest): Promise<Reply>;
  stopped(): boolean;
  /** The review as it grows, and the progress. */
  update(review: SpecReview, progress: ReviewProgress): void;
  /** `git` in the workspace root: its output and exit code. */
  git(args: string[]): Promise<{ output: string; code: number | null }>;
}

const MAX_TOKENS = 8192;

class Stopped extends Error {}

/** The base branch of the review: `origin/HEAD`, else the usual names that exist. */
export async function baseBranch(git: RunDeps['git']): Promise<string | null> {
  const head = await git(['rev-parse', '--abbrev-ref', 'origin/HEAD']).catch(() => null);
  const name = head?.code === 0 ? head.output.trim().split('\n')[0] : '';
  if (name && name !== 'origin/HEAD') return name;
  for (const candidate of ['origin/main', 'origin/master', 'main', 'master']) {
    const found = await git(['rev-parse', '--verify', '--quiet', candidate]).catch(() => null);
    if (found?.code === 0) return candidate;
  }
  return null;
}

/** The tool call of a step in a reply, or the reply's text (a model without tools). */
function answerOf(reply: Reply, tool: Tool): { call?: ToolCall; answer: unknown } {
  const call = reply.toolCalls.find((c) => c.name === tool.name);
  return call ? { call, answer: call.arguments } : { answer: reply.text };
}

/**
 * Runs a review: `review` holds the documents (and the scope once known). Never throws for a
 * model's answer (an invalid one becomes an `unclear` verdict); throws for the scope (no base,
 * no changes) and engine errors, which the caller shows.
 */
export async function runSpecReview(
  initial: SpecReview,
  choice: ScopeChoice,
  deps: RunDeps,
): Promise<SpecReview> {
  let review = initial;
  let progress: ReviewProgress = { phase: 'scope', done: 0, total: 0 };
  const publish = (change: Partial<SpecReview>, next?: Partial<ReviewProgress>) => {
    review = { ...review, ...change };
    progress = { ...progress, ...next };
    deps.update(review, progress);
  };
  const { env } = deps;
  const system = reviewSystem(deps.workspace, deps.tools);
  const ask = async (messages: Message[], tools: Tool[]) => {
    if (deps.stopped()) throw new Stopped();
    const reply = await deps.stream({
      system,
      messages,
      tools: deps.tools ? tools : [],
      maxTokens: MAX_TOKENS,
    });
    if (reply.cancelled || deps.stopped()) throw new Stopped();
    return reply;
  };

  try {
    // ── Scope ──
    let diff = '';
    if (choice.kind === 'diff') {
      const base = choice.base?.trim() || (await baseBranch(deps.git));
      if (!base) throw { code: 'specReviewBase', subject: 'origin/HEAD' };
      const out = await deps.git(['diff', '--merge-base', base, '--no-color', '--no-ext-diff']);
      if (out.code !== 0) throw { code: 'specReviewBase', subject: base };
      const files = parseDiff(out.output);
      if (!files.length) throw { code: 'specReviewNoChanges', subject: base };
      diff = diffWithin(env.redact(out.output), Math.floor(deps.inputBudget * 0.3));
      publish({ scope: { kind: 'diff', base, files: files.map((f) => f.path) } });
    } else publish({ scope: choice });
    const scope = scopeText(review.scope, diff);

    // ── Requirements ──
    const chunks = review.documents.flatMap((doc, index) =>
      chunkSpec(env.redact(doc.markdown), chunkSize(deps.inputBudget), index),
    );
    publish({}, { phase: 'extract', done: 0, total: chunks.length });
    const requirements: Requirement[] = [];
    const unquoted: string[] = [];
    for (const [index, chunk] of chunks.entries()) {
      const document = review.documents[chunk.doc];
      const first = userMessage(extractPrompt(chunk, document, deps.tools));
      let reply = await ask([first], [REQUIREMENTS_TOOL]);
      let { call, answer } = answerOf(reply, REQUIREMENTS_TOOL);
      let parsed = parseRequirements(answer, chunk.text);
      let kept: ParsedRequirement[] = parsed.requirements;
      if (parsed.errors.length) {
        // One repair round with the errors.
        const repair = repairPrompt(parsed.errors, REQUIREMENTS_TOOL, deps.tools);
        const messages: Message[] = [first, replyMessage(reply)];
        if (call) {
          const results: ToolResult[] = reply.toolCalls.map((c) => ({
            id: c.id,
            name: c.name,
            content: c.id === call!.id ? repair : 'Not run.',
            isError: true,
          }));
          messages.push(toolResultsMessage(results));
        } else messages.push(userMessage(repair));
        reply = await ask(messages, [REQUIREMENTS_TOOL]);
        ({ call, answer } = answerOf(reply, REQUIREMENTS_TOOL));
        parsed = parseRequirements(answer, chunk.text);
        // After the repair: the valid ones, and those whose quote was not found (marked).
        kept = [...parsed.requirements, ...parsed.invalid.filter((r) => r.unquoted)];
      }
      const numbered = numberRequirements(kept, chunk.doc, requirements.length + 1);
      kept.forEach((r, i) => r.unquoted && unquoted.push(numbered[i].id));
      requirements.push(...numbered);
      publish({ requirements: [...requirements], unquoted }, { done: index + 1 });
    }
    if (!requirements.length) throw { code: 'specReviewNoRequirements' };

    // ── Evidence and verdicts ──
    const reviewed = requirements.slice(0, MAX_REQUIREMENTS);
    const verdicts: Record<string, RequirementVerdict> = {};
    for (const r of requirements.slice(MAX_REQUIREMENTS))
      verdicts[r.id] = {
        id: r.id,
        status: 'unclear',
        evidence: [],
        explanation: '',
        skipped: 'budget',
      };
    publish(
      { verdicts: { ...verdicts }, beyondBudget: requirements.length - reviewed.length },
      { phase: 'evidence', done: 0, total: reviewed.length },
    );
    let runCalls = 0;
    const lineCounts = new Map<string, number | null>();
    const countLines = async (paths: string[]) => {
      for (const path of paths)
        if (!lineCounts.has(path))
          lineCounts.set(
            path,
            await env.readFile(path).then(
              (text) => text.split(/\r\n|\n|\r/).length,
              () => null,
            ),
          );
    };
    const tools = [...TOOLS.filter((t) => (EVIDENCE_TOOLS as readonly string[]).includes(t.name))];
    for (let start = 0; start < reviewed.length; start += BATCH_SIZE) {
      const batch = reviewed.slice(start, start + BATCH_SIZE);
      const ids = batch.map((r) => r.id);
      const messages: Message[] = [
        userMessage(evidencePrompt(batch, scope, deps.language, deps.tools)),
      ];
      let batchCalls = 0;
      let repaired = false;
      let found: RequirementVerdict[] = [];
      for (let round = 0; round < BATCH_TOOL_CALLS + 3; round++) {
        const spent = batchCalls >= BATCH_TOOL_CALLS || runCalls >= RUN_TOOL_CALLS;
        const reply = await ask(messages, spent ? [VERDICTS_TOOL] : [...tools, VERDICTS_TOOL]);
        messages.push(replyMessage(reply));
        const { call, answer } = answerOf(reply, VERDICTS_TOOL);
        const others = reply.toolCalls.filter((c) => c.name !== VERDICTS_TOOL.name);
        if (call || !others.length) {
          await countLines(citedPaths(answer));
          const checked = validateVerdicts(answer, ids, (p) => lineCounts.get(p) ?? null);
          found = checked.verdicts;
          if (!checked.errors.length || repaired) break;
          repaired = true;
          const repair = repairPrompt(checked.errors, VERDICTS_TOOL, deps.tools);
          if (reply.toolCalls.length)
            messages.push(
              toolResultsMessage(
                reply.toolCalls.map((c) => ({
                  id: c.id,
                  name: c.name,
                  content: c.id === call?.id ? repair : 'Not run: answer with record_verdicts.',
                  isError: true,
                })),
              ),
            );
          else messages.push(userMessage(repair));
          continue;
        }
        // Evidence: the read-only tools, within the budgets.
        const results: ToolResult[] = [];
        for (const c of others) {
          if (deps.stopped()) throw new Stopped();
          const allowed = (EVIDENCE_TOOLS as readonly string[]).includes(c.name);
          if (!allowed || batchCalls >= BATCH_TOOL_CALLS || runCalls >= RUN_TOOL_CALLS) {
            results.push({
              id: c.id,
              name: c.name,
              content: allowed ? BUDGET_SPENT : `${c.name} is not available here.`,
              isError: true,
            });
            continue;
          }
          batchCalls++;
          runCalls++;
          results.push((await runTool(c, env)).result);
        }
        messages.push(toolResultsMessage(results));
      }
      for (const v of found) verdicts[v.id] = v;
      for (const id of ids)
        verdicts[id] ??= {
          id,
          status: 'unclear',
          evidence: [],
          explanation: '',
          skipped: 'invalid',
        };
      publish(
        { verdicts: { ...verdicts } },
        { done: Math.min(reviewed.length, start + BATCH_SIZE) },
      );
    }
    publish({ status: 'done' }, { phase: 'done' });
    return review;
  } catch (error) {
    if (!(error instanceof Stopped)) {
      publish({ status: 'failed', error }, { phase: 'done' });
      throw error;
    }
    // Stopped: what was found stays; the rest is marked as not reviewed.
    const verdicts = { ...review.verdicts };
    for (const r of review.requirements)
      verdicts[r.id] ??= {
        id: r.id,
        status: 'unclear',
        evidence: [],
        explanation: '',
        skipped: 'stopped',
      };
    publish({ status: 'cancelled', verdicts }, { phase: 'done' });
    return review;
  }
}
