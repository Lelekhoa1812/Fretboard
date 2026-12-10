# Fretboard

A practice workbench for guitar, bass and ukulele. See any chord, scale or key on the neck, hear it, pick a playable fingering, tune up, let the microphone name the chord you are strumming, and ask a coach that answers by putting things on the fretboard.

Live: https://fretboard-ten.vercel.app

## What it does

- **Explore.** Chords (39 qualities), scales and modes (17), keys with diatonic triads or sevenths and Roman numerals, and a Notes view where you tap frets and Fretboard names the chord. Notes are spelled for the key (F♯ major has E♯, C°7 has B𝄫).
- **Fingerings.** Voicings are searched, not looked up: every fret combination in a hand position is checked for the chord's tones, a playable span and finger count, barres are detected, and the results are ranked. This works on every tuning, including drop D, DADGAD, open tunings, bass and re-entrant ukulele.
- **Hear it.** A plucked-string synth (Karplus–Strong) strums any shape or note.
- **Progressions.** Build one from a key, or let the coach load one, then step through or play along at a set tempo.
- **Listen.** A tuner (YIN pitch detection, cents from the nearest note and nearest open string) and a chord listener (spectral-peak chroma matched against chord templates that model overtones). The microphone opens only when you press the button and audio never leaves the device.
- **Coach.** An agent with theory and display tools. It looks facts up rather than recalling them, shows chords, scales and progressions on your fretboard, offers alternatives as playable cards, switches instrument, and writes practice plans into the Practice tab. Dictation is available where the browser supports speech recognition.
- **Practice.** Engaged minutes, streak, a two-week calendar, milestones and the current plan as a checklist. Stored in the browser only.

## How the coach works

`app/api/coach/route.ts` streams an AI SDK 7 agent (`lib/agent/coach.ts`) through FreeRouter, an OpenAI-compatible gateway.

- **Tools** (`lib/agent/tools.ts`), each with a zod schema: `lookup_chord`, `lookup_scale`, `key_harmony`, `identify_chord`, `chord_voicings`, `show_on_fretboard`, `show_chord_options`, `show_progression`, `set_instrument`, `save_practice_plan`. Display tools return directives that the browser applies once per tool call.
- **No keyword routing.** The model decides which tools to call from the instructions in `lib/agent/instructions.ts`; nothing parses the user's words.
- **Model chain** (`lib/agent/models.ts`): a fallback model that tries each model in order and fails over before the first token arrives (15 s per attempt). The default order comes from the live eval and measured latency; override it with `COACH_MODELS`.
- **Limits.** Six steps, 1,400 output tokens, 110 s total, 60 s per step, 5 s per tool, 4,000-character messages, 40 messages of history, and a per-instance rate limit (`COACH_RATE_PER_MINUTE`, default 20).

## Running it

Requires Node 22 or later.

```bash
npm install
```

Create `.env` (it is gitignored) with:

```
FREE_ROUTER_API_URL=https://…/v1
FREE_ROUTER_API_KEY=…
```

```bash
npm run dev
```

## Checks

```bash
npm run typecheck
```

```bash
npm test
```

Unit tests cover spelling, chord and scale construction, diatonic harmony, related keys, chord identification, voicing validity on every quality and root, and the pitch and chord detectors on synthetic audio.

The live eval sends 14 tasks to the real coach and checks tool calls and answers deterministically. It needs the `.env` above:

```bash
LIVE=1 npx vitest run tests/live/coach.live.test.ts
```

`EVAL_MODELS=a,b` runs each model on its own; `EVAL_REPEAT=n` repeats every task.

## Layout

```
app/            Next.js App Router: page, layout, global styles, /api/coach
components/     Workbench shell, Fretboard, Explorer, coach, listen and practice panels
lib/theory/     notes, chords, scales, instruments, voicing search
lib/audio/      synth, pitch and chord detection
lib/agent/      coach loop, tools, instructions, model chain, workspace schema
lib/progress/   on-device practice history
tests/          unit tests and the live eval
```

## Licence

See [LICENSE](LICENSE).
