import { convertToModelMessages, isStepCount, pruneMessages, safeValidateUIMessages, streamText, type ModelMessage, type UIMessage } from 'ai';
import { workspaceSchema, type Workspace } from './context';
import { buildInstructions, INSTRUCTIONS_VERSION, workspaceBlock } from './instructions';
import { coachModelChain, describe, fallbackModel } from './models';
import { buildTools } from './tools';

export const MAX_STEPS = 6;

export interface CoachRunOptions {
  messages: UIMessage[];
  workspace: Workspace;
  abortSignal?: AbortSignal;
  models?: string[];
  onEvent?: (e: { type: 'model' | 'fallback' | 'end' | 'error' | 'abort' | 'call' | 'history'; detail: string }) => void;
}

export async function runCoach(opts: CoachRunOptions) {
  const workspace = workspaceSchema.parse(opts.workspace);
  let servedBy = '';
  const model = fallbackModel(opts.models ?? coachModelChain(), {
    onModelSelected: (id) => {
      servedBy = id;
      opts.onEvent?.({ type: 'model', detail: id });
    },
    onAttemptFailed: (id, reason) => opts.onEvent?.({ type: 'fallback', detail: `${id}: ${reason}` }),
  });

  const tools = buildTools(workspace);
  const result = streamText({
    model,
    instructions: buildInstructions(),
    messages: await prepareMessages(opts.messages, workspace, tools, (d) => opts.onEvent?.({ type: 'history', detail: d })),
    tools,
    stopWhen: isStepCount(MAX_STEPS),
    // The last allowed step must write the answer rather than call more tools.
    prepareStep: ({ stepNumber }) => (stepNumber >= MAX_STEPS - 1 ? { toolChoice: 'none' as const } : undefined),
    maxOutputTokens: 3000,
    temperature: 0.3,
    maxRetries: 0, // the fallback chain handles provider failures
    // Tools that read the web get their own allowance (each has inner deadlines shorter than this).
    timeout: { totalMs: 110_000, stepMs: 80_000, toolMs: 5_000, tools: { find_songMs: 40_000, web_lookupMs: 30_000, show_tabMs: 20_000 } },
    abortSignal: opts.abortSignal,
    onEnd: ({ totalUsage, steps }) =>
      opts.onEvent?.({
        type: 'end',
        detail: JSON.stringify({ servedBy, steps: steps.length, tokens: totalUsage.totalTokens, version: INSTRUCTIONS_VERSION }),
      }),
    onError: ({ error }) => opts.onEvent?.({ type: 'error', detail: describe(error) }),
    onAbort: () => opts.onEvent?.({ type: 'abort', detail: servedBy }),
    // Per model call: the numbers that tell us whether the coach is getting slower or costlier.
    onLanguageModelCallEnd: (e) =>
      opts.onEvent?.({
        type: 'call',
        detail: JSON.stringify({
          model: servedBy,
          ttfoMs: e.performance.timeToFirstOutputMs ?? null,
          responseMs: e.performance.responseTimeMs,
          outputTps: e.performance.effectiveOutputTokensPerSecond,
          inTokens: e.usage.inputTokens,
          outTokens: e.usage.outputTokens,
          finish: e.finishReason,
        }),
      }),
  });

  return { result, servedBy: () => servedBy };
}

/**
 * History the model sees: starts at a user turn, keeps only recent tool
 * traffic (older tool outputs are summarised by the answers that followed),
 * drops reasoning from earlier turns, and puts the workspace block right
 * before the latest user message.
 */
export async function prepareMessages(
  ui: UIMessage[],
  workspace: Workspace,
  tools?: ReturnType<typeof buildTools>,
  note?: (detail: string) => void,
): Promise<ModelMessage[]> {
  const firstUser = ui.findIndex((m) => m.role === 'user');
  const trimmed = await trustedHistory(firstUser > 0 ? ui.slice(firstUser) : ui, tools, note);
  const converted = await convertToModelMessages(trimmed, { ignoreIncompleteToolCalls: true });
  const pruned = pruneMessages({
    messages: converted,
    reasoning: 'before-last-message',
    toolCalls: 'before-last-4-messages',
    emptyMessages: 'remove',
  });
  const lastUser = pruned.map((m) => m.role).lastIndexOf('user');
  const block: ModelMessage = { role: 'user', content: workspaceBlock(workspace) };
  return lastUser < 0 ? [block, ...pruned] : [...pruned.slice(0, lastUser), block, ...pruned.slice(lastUser)];
}

/**
 * History comes from the browser, so it is not trusted. Tool parts are checked
 * against the live tool schemas; if anything does not validate (a forged tool
 * result, a stale schema from an older deploy), the conversation keeps its
 * text and drops the tool traffic instead of failing the request.
 */
async function trustedHistory(ui: UIMessage[], tools: ReturnType<typeof buildTools> | undefined, note?: (d: string) => void): Promise<UIMessage[]> {
  if (!tools) return ui;
  const checked = await safeValidateUIMessages({ messages: ui, tools: tools as never });
  if (checked.success) return checked.data as UIMessage[];
  note?.(`dropped tool parts: ${checked.error.message.slice(0, 160)}`);
  return ui
    .map((m) => ({ ...m, parts: m.parts.filter((p) => p.type === 'text') }))
    .filter((m) => m.parts.length > 0);
}
