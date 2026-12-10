import { convertToModelMessages, isStepCount, pruneMessages, streamText, type ModelMessage, type UIMessage } from 'ai';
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
  onEvent?: (e: { type: 'model' | 'fallback' | 'end' | 'error' | 'abort'; detail: string }) => void;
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

  const result = streamText({
    model,
    instructions: buildInstructions(),
    messages: await prepareMessages(opts.messages, workspace),
    tools: buildTools(workspace),
    stopWhen: isStepCount(MAX_STEPS),
    // The last allowed step must write the answer rather than call more tools.
    prepareStep: ({ stepNumber }) => (stepNumber >= MAX_STEPS - 1 ? { toolChoice: 'none' as const } : undefined),
    maxOutputTokens: 3000,
    temperature: 0.3,
    maxRetries: 0, // the fallback chain handles provider failures
    timeout: { totalMs: 110_000, stepMs: 60_000, toolMs: 5_000 },
    abortSignal: opts.abortSignal,
    onEnd: ({ totalUsage, steps }) =>
      opts.onEvent?.({
        type: 'end',
        detail: JSON.stringify({ servedBy, steps: steps.length, tokens: totalUsage.totalTokens, version: INSTRUCTIONS_VERSION }),
      }),
    onError: ({ error }) => opts.onEvent?.({ type: 'error', detail: describe(error) }),
    onAbort: () => opts.onEvent?.({ type: 'abort', detail: servedBy }),
  });

  return { result, servedBy: () => servedBy };
}

/**
 * History the model sees: starts at a user turn, keeps only recent tool
 * traffic (older tool outputs are summarised by the answers that followed),
 * drops reasoning from earlier turns, and puts the workspace block right
 * before the latest user message.
 */
export async function prepareMessages(ui: UIMessage[], workspace: Workspace): Promise<ModelMessage[]> {
  const firstUser = ui.findIndex((m) => m.role === 'user');
  const trimmed = firstUser > 0 ? ui.slice(firstUser) : ui;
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
