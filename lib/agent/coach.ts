import { convertToModelMessages, isStepCount, streamText, type UIMessage } from 'ai';
import { workspaceSchema, type Workspace } from './context';
import { buildInstructions, INSTRUCTIONS_VERSION } from './instructions';
import { coachModelChain, describe, fallbackModel } from './models';
import { buildTools } from './tools';

export const MAX_STEPS = 6;

export interface CoachRunOptions {
  messages: UIMessage[];
  workspace: Workspace;
  abortSignal?: AbortSignal;
  models?: string[];
  onEvent?: (e: { type: 'model' | 'fallback' | 'end' | 'error'; detail: string }) => void;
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
    instructions: buildInstructions(workspace),
    messages: await convertToModelMessages(opts.messages),
    tools: buildTools(workspace),
    stopWhen: isStepCount(MAX_STEPS),
    maxOutputTokens: 1400,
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
  });

  return { result, servedBy: () => servedBy };
}
