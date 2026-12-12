import { convertToModelMessages, experimental_createSteering, isStepCount, pruneMessages, safeValidateUIMessages, streamText, type ModelMessage, type UIMessage } from 'ai';
import { workspaceSchema, type Workspace } from './context';
import { buildInstructions, INSTRUCTIONS_VERSION, workspaceBlock } from './instructions';
import { coachModelChain, describe, fallbackModel } from './models';
import { cutGuard, leakGuard, markupGuard, reviewAnswer } from './guards';
import { buildTools } from './tools';

export const MAX_STEPS = 6;

export interface CoachRunOptions {
  messages: UIMessage[];
  workspace: Workspace;
  abortSignal?: AbortSignal;
  models?: string[];
  /** A model to use instead of the gateway chain (tests). */
  model?: Parameters<typeof streamText>[0]['model'];
  onEvent?: (e: { type: 'model' | 'fallback' | 'end' | 'error' | 'abort' | 'call' | 'history' | 'guard'; detail: string }) => void;
}

export async function runCoach(opts: CoachRunOptions) {
  const workspace = workspaceSchema.parse(opts.workspace);
  let servedBy = '';
  const model = opts.model ?? fallbackModel(opts.models ?? coachModelChain(), {
    onModelSelected: (id) => {
      servedBy = id;
      opts.onEvent?.({ type: 'model', detail: id });
    },
    onAttemptFailed: (id, reason) => opts.onEvent?.({ type: 'fallback', detail: `${id}: ${reason}` }),
  });

  const tools = buildTools(workspace);
  // One review per answer: the app checks what the model wrote and called, and
  // if something is wrong (a shape the engine reads differently, a claim that
  // something is on the fretboard with no display call, note facts with no
  // tool) it adds one more step with a note that asks for the fix.
  const steering = experimental_createSteering();
  const called: string[] = [];
  let said = '';
  let reviewed = false;
  const instructions = buildInstructions();
  const result = streamText({
    model,
    // Tools that read the web get their own allowance (each has inner deadlines shorter than this).
    // A step allows for one model failing slowly and the next one answering.
    timeout: { totalMs: 110_000, stepMs: 95_000, toolMs: 5_000, tools: { find_songMs: 40_000, web_lookupMs: 30_000, show_tabMs: 20_000, find_pieceMs: 25_000 } },
    instructions,
    messages: await prepareMessages(opts.messages, workspace, tools, (d) => opts.onEvent?.({ type: 'history', detail: d })),
    tools,
    stopWhen: isStepCount(MAX_STEPS),
    // The last allowed step must write the answer rather than call more tools.
    // Some models still emit a tool call under toolChoice none (a provider error, then no answer), so the
    // last step is also offered no tools at all.
    prepareStep: ({ stepNumber }) => (stepNumber >= MAX_STEPS - 1 ? { toolChoice: 'none' as const, activeTools: [] } : undefined),
    experimental_steering: steering,
    experimental_transform: [
      leakGuard(instructions, () => opts.onEvent?.({ type: 'guard', detail: 'instructions recited; answer cut' })),
      cutGuard((err) => opts.onEvent?.({ type: 'guard', detail: `stream cut after the answer began: ${describe(err)}` })),
      markupGuard((what) => opts.onEvent?.({ type: 'guard', detail: what === 'markup' ? 'tool call written as text; removed' : 'tools ran but no answer was written; note added' })),
    ],
    onStepEnd: (step) => {
      called.push(...step.toolCalls.map((c) => c.toolName));
      said += step.text;
      if (reviewed || step.toolCalls.length) return;
      const note = reviewAnswer({ text: said, called }, workspace);
      if (!note) return;
      reviewed = true;
      opts.onEvent?.({ type: 'guard', detail: note.slice(0, 120) });
      void steering.queue(note);
    },
    maxOutputTokens: 3000,
    temperature: 0.3,
    maxRetries: 0, // the fallback chain handles provider failures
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
  // App checks added mid-answer (steering notes) were for that answer only.
  const unsteered = ui.map((m) => ({ ...m, parts: m.parts.filter((p) => (p.type as string) !== 'steering-message') }));
  const trimmed = await trustedHistory(firstUser > 0 ? unsteered.slice(firstUser) : unsteered, tools, note);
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
