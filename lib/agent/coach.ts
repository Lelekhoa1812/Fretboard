import { convertToModelMessages, experimental_createSteering, isStepCount, pruneMessages, safeValidateUIMessages, streamText, type ModelMessage, type UIMessage } from 'ai';
import { workspaceSchema, type Workspace } from './context';
import { buildInstructions, INSTRUCTIONS_VERSION, workspaceBlock } from './instructions';
import { coachModelChain, describe, fallbackModel } from './models';
import { cutGuard, findIssue, gateGuard, givesFingers, leakGuard, markupGuard, numeralsIn, reviewAnswer, stopNote, toolFretsAndFingers, type Gate } from './guards';
import { wrapLists } from './repair';
import { buildTools } from './tools';

const ADVANCED = new Set(['advanced', 'expert']);

export const MAX_STEPS = 7;
/** Tool calls one answer may make before it must be written. */
export const TOOL_BUDGET = 4;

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
  // Four reviews at most: the first stops a wrong sentence, the rest the next times the same answer goes wrong; the step cap still bounds the run.
  let reviews = 0;
  let fromMemory = false;
  let noFingering = false;
  let gaveFingers = false;
  const numerals: string[] = [];
  const urls: string[] = [];
  let sourcedRights = false;
  // The open note each fretboard lookup gave for a string number (1 is the highest-pitched), so a string named by note and number is checked.
  const stringNotes: Record<number, string> = {};
  // Fret and finger numbers any tool returned this answer: an advanced answer may name only these.
  const toolFrets = new Set<number>();
  const toolFingers = new Set<number>();
  let warnedLast = false;
  // The last allowed step cannot be rewritten, so a sentence that fails its checks there is left out with a plain line, not held for a step that never comes.
  let lastStep = false;
  let budgetSpent = false;
  const instructions = buildInstructions();
  // Each answer is read a sentence ahead of the user: what the app finds wrong is held back, never shown and then corrected.
  const gate: Gate = {
    active: () => reviews < 4 && !lastStep,
    check: (draft, final) => findIssue({ text: said + draft, called, fromMemory, noFingering, gaveFingers, numerals, urls, sourcedRights, stringNotes, frets: [...toolFrets], fingers: [...toolFingers] }, workspace, final),
    onIssue: (issue, held) => {
      // An appended line is the app's own words after the answer: nothing for the model to fix, so no note and no review.
      if (issue.mode === 'append') return;
      // Once the reviews are spent, nothing more is asked of the model (the gate leaves out what still fails and says so).
      if (!gate.active()) return;
      reviewed = true;
      reviews++;
      const note = stopNote(issue, held);
      opts.onEvent?.({ type: 'guard', detail: note.slice(0, 120) });
      void steering.queue(note);
    },
  };
  const result = streamText({
    model,
    // Tools that read the web get their own allowance (each has inner deadlines shorter than this).
    // A step allows for one model failing slowly and the next one answering.
    timeout: { totalMs: 110_000, stepMs: 95_000, toolMs: 5_000, tools: { find_songMs: 40_000, web_lookupMs: 30_000, show_tabMs: 20_000, find_pieceMs: 25_000 } },
    instructions,
    messages: await prepareMessages(opts.messages, workspace, tools, (d) => opts.onEvent?.({ type: 'history', detail: d })),
    tools,
    // Follow-up chips end the answer once it has words; chips with no answer yet get one more round to write it.
    // A step that only noted something about the learner (remember_learner) has nothing left to add once the words are written.
    stopWhen: [
      isStepCount(MAX_STEPS),
      ({ steps }) => !!steps.at(-1)?.toolCalls.some((c) => c.toolName === 'offer_followups') && steps.some((x) => x.text.trim().length > 0),
      ({ steps }) => {
        const last = steps.at(-1);
        return !!last && last.toolCalls.length > 0 && last.toolCalls.every((c) => c.toolName === 'remember_learner') && steps.some((x) => x.text.trim().length > 0);
      },
    ],
    // The last allowed step must write the answer rather than call more tools.
    // Some models still emit a tool call under toolChoice none (a provider error, then no answer), so the
    // last step is also offered no tools at all.
    prepareStep: ({ stepNumber, steps }) => {
      // A turn gets a budget of tool calls, not only of steps: after it, the next step writes the answer.
      // Noting something about the learner costs the answer nothing, so it does not use up the budget.
      const calls = steps.reduce((n, s) => n + s.toolCalls.filter((c) => c.toolName !== 'remember_learner').length, 0);
      if (calls >= TOOL_BUDGET && !budgetSpent) {
        budgetSpent = true;
        // Told to "write the answer", a model that has already written one writes it all again in new words.
        void steering.queue(said.trim().length > 200
          ? '[App check, not from the user] You have used your tool calls for this answer, and the user has already read what you wrote. Do not start again or say any of it a second time: add only what is still missing (a fact from the last results, or the practice step), in a few lines.'
          : '[App check, not from the user] You have used your tool calls for this answer. Write the answer now from the results you have, as your instructions describe, and say plainly what you could not check.');
      }
      if (calls >= TOOL_BUDGET) return { toolChoice: 'none' as const, activeTools: [] };
      // One step before the last, say so: a run that spends its steps on lookups must still end with the answer.
      if (stepNumber === MAX_STEPS - 2 && !warnedLast) {
        warnedLast = true;
        void steering.queue('[App check, not from the user] This is your last step. Do not look anything up and do not narrate. Write the answer now from the tool results you have, and say plainly what you could not check.');
      }
      if (stepNumber >= MAX_STEPS - 1) {
        lastStep = true;
        return { toolChoice: 'none' as const, activeTools: [] };
      }
      return undefined;
    },
    experimental_steering: steering,
    experimental_transform: [
      leakGuard(instructions, () => opts.onEvent?.({ type: 'guard', detail: 'instructions recited; answer cut' })),
      // Advanced and expert answers are checked whole before the learner sees any of them: their words wait for each step's check.
      gateGuard(gate, { buffer: ADVANCED.has(workspace.practice?.level ?? '') }),
      cutGuard((err) => opts.onEvent?.({ type: 'guard', detail: `stream cut after the answer began: ${describe(err)}` })),
      markupGuard((what) => opts.onEvent?.({ type: 'guard', detail: what === 'markup' ? 'tool call written as text; removed' : 'tools ran but no answer was written; note added' })),
    ],
    onStepEnd: (step) => {
      called.push(...step.toolCalls.map((c) => c.toolName));
      said += step.text;
      // A card the app could not check against a source: the answer has to say so.
      if (step.toolResults?.some((r) => givesFingers(r.toolName, r.output))) gaveFingers = true;
      for (const r of step.toolResults ?? []) numerals.push(...numeralsIn(r.output));
      for (const r of step.toolResults ?? []) {
        const got = toolFretsAndFingers(r.output);
        for (const n of got.frets) toolFrets.add(n);
        for (const n of got.fingers) toolFingers.add(n);
      }
      for (const r of step.toolResults ?? []) {
        if (r.toolName !== 'fretboard_notes') continue;
        const strings = (r.output as { strings?: unknown } | undefined)?.strings;
        if (!Array.isArray(strings)) continue;
        for (const s of strings as Array<{ string?: unknown; open?: unknown }>) if (typeof s.string === 'number' && typeof s.open === 'string') stringNotes[s.string] = s.open;
      }
      // Only the library search says a work's rights: a tool that echoes the model's own source (show_tab) does not check it.
      if (step.toolResults?.some((r) => r.toolName === 'find_piece' && Array.isArray((r.output as { pieces?: unknown } | undefined)?.pieces) && ((r.output as { pieces: unknown[] }).pieces.length > 0))) sourcedRights = true;
      for (const call of step.toolCalls) {
        const url = (call.input as { url?: unknown } | undefined)?.url;
        if (typeof url === 'string') urls.push(url);
      }
      if (step.toolResults?.some((r) => r.toolName === 'lookup_scale' && typeof (r.output as { pianoFingering?: unknown } | undefined)?.pianoFingering === 'string')) noFingering = true;
      if (step.toolResults?.some((r) => (r.toolName === 'show_tab' || r.toolName === 'show_song') && (r.output as { fromMemory?: unknown } | undefined)?.fromMemory === true)) fromMemory = true;
      // Chips came with cards but no words: ask for the answer itself, without more chips.
      if (!said.trim() && step.toolCalls.some((c) => c.toolName === 'offer_followups')) {
        void steering.queue('[App check, not from the user] You offered follow-ups but wrote no answer, so the user sees only cards. Write the answer now from your tool results, as your instructions describe. Do not call offer_followups or any other tool again.');
        return;
      }
      // The words were reviewed as they went (gateGuard); an answer with no words at all is caught here.
      if (reviewed || step.toolCalls.length || said.trim()) return;
      const note = reviewAnswer({ text: said, called, fromMemory, noFingering, gaveFingers, numerals, urls, sourcedRights }, workspace);
      if (!note) return;
      reviewed = true;
      opts.onEvent?.({ type: 'guard', detail: note.slice(0, 120) });
      void steering.queue(note);
    },
    repairToolCall: async ({ toolCall, inputSchema }) => {
      const input = wrapLists(toolCall.input, await inputSchema({ toolName: toolCall.toolName }));
      return input === null ? null : { ...toolCall, input };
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
