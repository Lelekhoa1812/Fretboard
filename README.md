# Fretboard

A practice workbench for guitar, bass, ukulele, violin, viola, cello and piano. See any chord, scale or key on the neck or keyboard, hear it, pick a playable fingering, tune up, let the microphone name the chord you are strumming, and ask a coach that answers by putting things on the fretboard.

Live: https://fretboard-mu-two.vercel.app

## What it does

- **Explore.** Chords (39 qualities), scales and modes (17), keys with diatonic triads or sevenths and Roman numerals, and a Notes view where you tap frets and Fretboard names the chord. Notes are spelled for the key (F♯ major has E♯, C°7 has B𝄫).
- **Fingerings.** Voicings are searched, not looked up: every fret combination in a hand position is checked for the chord's tones, a playable span and finger count, barres are detected, and the results are ranked. This works on every tuning, including drop D, DADGAD, open tunings, bass and re-entrant ukulele.
- **Hear it.** Recorded instruments play any shape or note: acoustic, classical and electric guitar, electric bass, harp, grand piano, organ, violin, viola, cello, double bass, flute, clarinet, saxophone, trumpet and xylophone (Settings, Sound), with a plucked-string synth (Karplus–Strong) while the recordings load. Samples are self-hosted under CC BY 3.0; see [CREDITS.md](CREDITS.md).
- **Violin, viola, cello and piano.** The bowed instruments show a fretless fingerboard with beginner finger tapes (1 to 4) and a guide at every semitone. The piano shows a keyboard: chords as one inversion at a time (root position, first, second, third), scales and keys on every octave, and keys you press name the chord.
- **Playground.** A section of its own, in three tabs named for what you came to do. **Play** (the default): pick an instrument from a row of seven (it starts as the app's instrument and is remembered), and it is there, large, ready at the first touch or key press; switch between **Notes** and **Chords** (seven chord pads in a key, as in GarageBand), choose a sound, and press **Record** to hear yourself back or keep the take for the editor. **Learn a piece**: pick a starter piece, one of your own MIDI files (add or drop a `.mid`; they are kept on this device), a piece the coach sent, or one of the more than 2,000 pieces in the [Mutopia Project](https://www.mutopiaproject.org)'s public-domain library (search by composer or title, only for your instrument if you like, every movement of a suite). Then watch it, play along in time, or have it wait for each note, at 25–100% speed, one hand or both on piano. Piano pieces fall onto the keyboard like a lesson video; on a string instrument the piece comes down a highway of strings onto the fingerboard, each note showing its fret (or, on violin, viola and cello, its finger). The piece is arranged for the instrument you choose: piano keeps both hands, a piece with its own part for your instrument keeps that part, and anything else gives you the tune (the lowest line on bass) in the octave your instrument plays it in, placed where the hand stays in position, while the app plays the rest on piano. **Write and record**: several tracks, each with its instrument and sound; record from the instrument with a bar of count-in and optional snap to sixteenths, draw notes on a grid, or write them as notes (`C4 D4:0.5 C4+E4+G4:2`) or ASCII tab; play back with a click and loop; save in the browser; import and download MIDI files or the Playground's own JSON. The computer keyboard plays every instrument, read by key position so any layout works: piano keys (the A row white, W E T Y U O P black, Z/X octave, C/V velocity, Space to sustain), strings by rows (each row of keys is a string, the number row the highest; arrows move across more strings), and chord pads (1 to 7, Shift for sevenths). The letters are printed on the on-screen keys and strings, and are hidden on touch screens. When you learn a piece, the keys move to where the piece is played.
- **Working on a hard passage.** In **Learn a piece**, loop any run of bars, optionally a step faster every other pass up to full speed. **Wait for me** holds the music at each of your notes until the microphone, a MIDI keyboard or the screen gives it: a note struck again while it rings counts, a chord counts when all of it sounds, **Skip** moves past one that will not register, and a bar shows how loud the microphone hears you. While anything plays or listens the screen stays on, and on an iPhone the app is heard with the silent switch on.
- **Scored play-along.** **Play along** counts in a bar, then hears your instrument (or a MIDI keyboard or the screen) and says how many notes it caught, whether you ran early or late, and which bars to loop. The last pass and your best are kept for each piece on this device. Timing from a microphone is approximate, and headphones help.
- **Record and compare.** Tick **Record me** in Play along, then play your take back on its own, or together with the piece from the same first beat. The take stays in the page: it is never saved or sent, and is gone when you leave the piece.
- **Tap the rhythm.** In Practice, hear two bars and tap them back: it shows which notes you caught, your extra taps and whether you run early or late.
- **Read the note.** In Practice, name notes from a staff in your instrument's clef (treble, alto, bass, or both for piano), from notes on the staff to ledger lines, sharps and flats.
- **Your own recording.** In Learn a piece, open an audio file of yours, slow it to half speed without changing its pitch, and loop the hard part. The file stays on your device.
- **Sheet music files.** Learn a piece opens MusicXML (`.musicxml`, `.xml`, `.mxl`) exported from notation programs, as well as MIDI.
- **For violin, viola and cello.** The tuner adds a drone to play against (any note, with or without its fifth) and a trace of your pitch over the last ten seconds, so drifting sharp or flat shows.
- **Every instrument gets its own part.** Songs and pieces from the coach are arranged for the instrument chosen: ukulele shapes and tab on ukulele; a bass line (roots, fifths, walking at higher levels) on bass; on violin, viola and cello a bowed line or double stops with string and finger while the app plays the chords on piano; and two hands with falling notes on piano. No capo or strumming is offered on instruments that do not use them. The coach's empty screen also opens the starter pieces in the Playground for the current instrument. Ask the coach for classical or traditional pieces to learn ("Bach for cello", "easy Carcassi", "the whole of Für Elise") and it searches the public-domain library and shows a card of pieces, each opening in Learn a piece on your instrument.
- **Progressions.** Build one from a key, or let the coach load one, then step through or play along at a set tempo.
- **Tune.** Every string and bowed instrument has a string-by-string tuner, one tap from the neck and the Playground (**Tune**). Each open string is measured against its own target, so a string a tone flat never reads as in tune; it works out which string you played (or you pick it), and a coach says in plain words which way to turn and how far, warns when the pitch is moving the wrong way or you have gone past, and ticks each string once it holds. A drawing of the headstock or pegbox lights the peg in hand, a string shakes while it is heard, a round dial gives the last few cents the most room and plays the target note when tapped, and strobe stripes drift flat or sharp until the note is exact. The screen stays on while listening, and on guitar, bass and ukulele a strum check listens to all the open strings at once and names any that are out; movement stops for reduced motion. Violin, viola and cello are tuned A first, then in pure fifths, with each reference note sounded with its neighbour. Presets include drop, open and whole-step-down tunings, five-string high C, ukulele D tuning, violin cross-tunings and cello scordatura.
- **Listen.** A tuner (YIN pitch detection) and a chord listener (spectral-peak chroma matched against chord templates that model overtones). The microphone opens only when you press the button and audio never leaves the device.
- **Coach.** An agent with theory and display tools. It looks facts up rather than recalling them, shows chords, scales and progressions on your fretboard, offers alternatives as playable cards, switches instrument, and proposes practice plans as a card you add to the Practice tab. It can quiz you (questions and answers are generated and graded by the theory engine, never by the model), offers tappable follow-ups, looks at a photo (it writes down the frets it reads, names the chord with the engine and shows them as an editable card, because free vision models misread chord-diagram dots about half the time), and keeps earlier conversations on your device with edit-and-resend. Dictation is available where the browser supports speech recognition, and there is a hands-free voice mode (below).
- **Talk to the coach.** Hands-free voice mode: ask out loud, the answer is read aloud sentence by sentence as it streams, and the coach listens again when it finishes. You can talk over it to interrupt (best with headphones) or press Stop.
- **Lessons and levels.** Ask the coach to teach you something and it builds a short lesson card you step through: one idea per step, with a button to put it on the fretboard, a groove to play along with and an app-graded check. A four-level path (beginner, intermediate, advanced, expert; 25 units, filtered for guitar, bass or ukulele) keeps the order sensible, and the coach pitches every answer at the level you set in Practice.
- **Rhythm and styles.** A library of 19 strumming and picking grooves (folk strum, shuffle, reggae skank, funk sixteenths, Travis picking, bossa, metal gallop and more) drawn step by step with their count and played on any chord or progression with a metronome and tempo control. Progressions can play with a groove, one bar per chord, while the neck follows. Twelve genre profiles (blues, rock, pop, folk, country, jazz, funk, reggae, metal, bossa nova, soul, punk) give the coach exact progressions realised in any key, scales to solo with, chord colours, grooves and a practice step per level.
- **Play it, I'll listen.** Lesson steps that show a chord let you play it into the microphone. The app tells you whether it heard that chord, and on a near miss names the note that's off (for example G♯ where Em needs G). Then you can ask the coach why. Audio stays in the browser and nothing is recorded.
- **Pieces as playable tab.** Ask to play a piece note by note or fingerstyle and the coach puts a tab card in the chat: the app places every note on the strings (keeping the hand in one position where it can), marks the picking fingers (p i m a), and plays it at 25–100% speed with a count-in and a loop on any bars. Fingerstyle accompaniments are built from the chords with patterns for each level (p-i-m-a arpeggios, ballad eighths and Travis picking up to broad nocturne arpeggios, bossa and jazz comping, with voice-led shapes up the neck for advanced players). Melodies are written only for public-domain music (the app requires the composer's death year and refuses anything still protected); for copyrighted pieces the coach gives the accompaniment and the user can paste a tab they own to make it playable. The card reads like printed tab (TAB clef, string names, rhythm stems and beams, chord names, picking fingers), shows the left-hand shapes (tap one to see it on the neck), and teaches in steps: hold the shapes, right hand only on open strings, two bars slowly on a loop, then the whole phrase. A pasted tab, up to a whole piece, becomes the same lesson: the app marks thumb and fingers, names each bar's chord, splits melody and bass for practice, and gives the coach bar-by-bar facts to teach from. The coach's empty state offers five pieces to start from one tap (Endless Love from The Myth, Chopin's Nocturne Op. 9 No. 2, Always With Me, River Flow in You, Autumn Leaves as fingerstyle jazz).
- **Tab sites are linked, not read.** For a note-for-note tab of a song, the coach links to Songsterr's search page. It asks Songsterr for nothing and reads no page from Songsterr or Ultimate Guitar, whose rules do not allow it; a tab you paste in still plays on a card.
- **Songs, broken down by level.** "Teach me <song>" looks the song up on the web through the FreeRouter gateway (`/v1/search`), reads the chord sheets, and keeps only sections and chords: lyric lines are dropped in code. The song card shows one arrangement per level, worked out by the app: beginners get open triads with the capo that makes them easy, intermediates get sevenths, advanced and expert players get the chords as written. Chord chips play each shape, a groove plays along per section, and the hardest change goes to the changes drill. Without search access it says the chart is from memory and unchecked.
- **Placement check.** "What level am I?" gets a teacher's first-lesson check: what you can already play, then nine app-graded questions from easy to hard. The app (not the model) works out the level and offers to set it.
- **Guided practice sessions.** "Practise with me for 20 minutes" gets a timed session built for the learner's level and weak spots: warm-up, technique, chord changes, rhythm, ear training. The card runs each block on a countdown and opens what it needs (the mic chord check, the changes drill, a groove player, a graded quiz); finished sessions count towards practice minutes and the coach sees them.
- **Checked shapes in chat.** Any chord shape the coach writes (x-x-0-2-3-2, x32010) becomes a chip you can tap to see and hear on the fretboard. The theory engine checks each one against the chord the text names and flags a wrong one with what it really is; the live eval fails any answer with a wrong shape.
- **One-minute changes.** A drill for switching between two chords: the app counts each clean change for a minute by ear (or you tap), keeps your best per pair, and the coach uses those scores to pick what to drill. Lessons with two chords offer it too.
- **Standard shapes first.** Chord lists, lessons and handouts lead with the shape method books teach (open D as xx0232, B♭ as the A-shape barre), not just the fullest voicing.
- **Ear training.** Quizzes that play two notes or a chord and ask you to name the interval or the chord type, from major against minor up to half-diminished and augmented. The engine picks and grades them; you can replay a sound or hear a chord note by note, and results feed the same spaced review as other quizzes.
- **Handouts.** Lesson and plan cards (and the plan in Practice) print as a plain handout, or save as PDF, with fingerings, scale notes and strumming counts written out by the theory engine.
- **Practice.** Engaged minutes, streak, a two-week calendar, milestones and the current plan as a checklist. Quiz results build a per-skill record with spaced review (1, 3, 7, 14 and 30 days; a miss comes back in ten minutes) that you can see and clear; the coach uses it to choose what to quiz. Stored in the browser only.
- **Metronome.** One tap away on every screen, and it keeps going when its panel is closed: 2/4 to 7/8, one to four clicks a beat, tap tempo, and a speed trainer that raises the tempo every few bars up to a target. Playing along counts as practice time.
- **Find the note.** A one-minute game on the player's own neck or keys, in the tuning and capo they have on. Each place is a spaced-review item, so missed notes come back sooner.
- **Circle of fifths.** In the Keys view: tap a key, or move with the arrow keys, to see its chords, signature, relative key and neighbours.
- **Capo, own tunings and A4.** A capo at frets 1 to 9 (fretted instruments): frets count from it and chord names are what sounds. Any tuning within seven semitones of standard can be made in Settings. The tuner's A4 goes from 415 to 466 Hz and every sound follows it.
- **Share links.** Copy link opens the same chord, scale, key or notes on the same instrument, tuning, capo and fingering.
- **Backup.** Practice holds a button that saves everything on the device to one file, and another that loads it elsewhere. The file leaves out the synced-history key.
- **Install and offline.** It installs from the browser. The neck, sounds already used, tuner, metronome and practice work without a connection; the coach and song search do not.

## How the coach works

`app/api/coach/route.ts` streams an AI SDK 7 agent (`lib/agent/coach.ts`) through FreeRouter, an OpenAI-compatible gateway.

- **Tools** (`lib/agent/tools.ts`), each with a zod schema: `lookup_chord`, `lookup_scale`, `key_harmony`, `identify_chord`, `chord_voicings`, `chord_from_frets`, `barre_shape`, `chord_changes`, `practice_session`, `placement_check`, `find_song`, `show_song`, `show_tab`, `web_lookup`, `fretboard_notes`, `interval`, `show_on_fretboard`, `show_chord_options`, `show_progression`, `set_instrument`, `save_practice_plan`, `create_quiz`, `style_guide`, `show_rhythm`, `lesson_path`, `start_lesson` and `offer_followups` (no `execute`: it ends the answer and the browser draws the chips). Display tools return directives that the browser applies once per tool call. `show_on_fretboard` only accepts fingerings the voicing engine produces, and `set_instrument` changes the instrument for the rest of the same answer.
- **No keyword routing.** The model decides which tools to call from the instructions in `lib/agent/instructions.ts`; nothing parses the user's words.
- **Model chain** (`lib/agent/models.ts`): a fallback model that tries each model in order and fails over before the first content arrives (15 s to connect, 45 s to the first content). If a healthy model has said nothing after 5 s, the next one is asked too and the first to answer is used, so a slow start can cost two calls. If FreeRouter has not started after 10 s, NVIDIA is also asked directly (when its key is set). An empty response counts as a failure. The default order comes from the live eval and measured latency; override it with `COACH_MODELS`.
- **When FreeRouter is down** (`lib/agent/direct.ts`): the chain carries on to Google, NVIDIA, OpenRouter and Mistral directly, each only when its key is set (`GEMINI_API_KEY`, `NVIDIA_NIM_API_KEY`, `OPEN_ROUTER_API_KEY`, `MISTRAL_API_KEY`, with `_1`, `_2` for more). Web search does the same with `EXA_API_KEY`, `TAVILY_API_KEY` and `FIRECRAWL_API_KEY`, and `lib/agent/fetchpage.ts` reads public pages itself, refusing private addresses. `COACH_DIRECT=off` turns the model fallback off.
- **Circuit breaker** (`lib/agent/health.ts`): a model that times out, rate-limits or returns a server error cools down for 20 s, doubling up to 5 minutes and honouring `Retry-After`, so other requests try healthy models first. Errors caused by one request (a 400) do not count. A spent quota sits out 5 minutes, then 10, 20 and 30 while it stays spent, and this is shared between server instances through MongoDB.
- **Concurrency gate** (`lib/server/gate.ts`): at most `COACH_MAX_CONCURRENT` runs (default 6) stream at once per instance, with up to `COACH_MAX_QUEUE` (24) waiting for at most `COACH_QUEUE_WAIT_MS` (25 s). Beyond that the route answers 503 with `Retry-After`, and the client counts down before it lets you retry.
- **Context.** The system instructions never change; what is on screen goes in a `<workspace>` data block before your latest message. Old tool traffic and reasoning are pruned from the history.
- **History is not trusted.** The browser sends it, so tool parts are validated against the live tool schemas; on a mismatch they are dropped and the text is kept. A photo is accepted only on the latest message (one image, a small JPEG, PNG or WebP data URL).
- **Metrics.** Each model call reports time to first output, call time and input tokens through `@vercel/functions` metrics, labelled with the model that served it.
- **Limits.** Six steps (the last one must write the answer), 3,000 output tokens per step, 110 s total, 95 s per step, 5 s per tool, 4,000-character messages, 96 KB request bodies, 40 messages of history, and a rate limit counted across servers when MongoDB is set, else per instance (`COACH_RATE_PER_MINUTE`, default 20).

## How voice mode works

`components/coach/useVoiceMode.ts` runs listen → send → speak → listen.

- **Listening.** The browser's own speech recognition, which gives live words with no extra wait. Where a browser has none (Firefox) or its service is unreachable, the microphone is recorded instead: a loudness endpointer (`lib/voice/endpoint.ts`) cuts the turn (120 ms of speech to start; 0.9 s of silence to end, 1.4 s after a short utterance; blips under 250 ms dropped; 30 s maximum; an adaptive room-noise floor), and `POST /api/voice/transcribe` transcribes 16 kHz WAV through FreeRouter.
- **Why the browser first.** FreeRouter's `/audio/transcriptions` and `/audio/speech` endpoints exist but had no models behind them on 2026-12-10. Gemini 3.5 Flash-Lite on the chat endpoint does transcribe audio (6 of 6 music phrases right, written as B♭ and F#m7b5), but takes 6 to 13 s, which is too slow as the main path. The audio is not stored.
- **Speaking.** The browser's speech synthesis, using the best installed voice for your language. `lib/voice/speakable.ts` turns the written answer into speech ("B♭maj7" is read as "B flat major seven", "x32010" string by string, "ii–V–I" as "two, five, one") and splits it into sentences, so speaking starts with the first one.
- **Answers for the ear.** In voice mode the workspace block carries `"voice": true`, and the instructions ask for two to four spoken sentences, no lists or tables, and to read misrecognised words for sound ("be flat" is B♭). The instructions themselves do not change, so they stay cacheable.
- **Interrupting.** While the coach speaks, the microphone level is watched: 250 ms of speech pauses it, 500 ms stops the answer and listens. The first second of each answer measures how loud the coach's own voice is at the microphone, and speech must be clearly louder than that, so laptop speakers do not trigger it. It is on by default on desktop and off on touch devices.
- **Latency.** Each turn records the time from the end of your speech to the first word and to the first sound (`window.__voiceLatency`, and "Last reply began … after you stopped" under Voice settings). Most of that time is the model.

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

To add the fallback providers, copy the keys from a FreeRouter checkout beside this one (it prints counts, never values):

```bash
node scripts/sync-provider-keys.mjs
```

```bash
npm run dev
```

## Optional synced history

Conversations stay on the device unless the user ticks "Keep my history across visits" in the History panel. Then text-only conversations (never photos) are stored in MongoDB under a random key generated in the browser; the server keeps only its SHA-256, caps 30 conversations per key and deletes them after 90 days, and turning the option off deletes them at once. It needs `MONGODB_URI` and optionally `FRETBOARD_MONGODB_DB` (default `fretboard`, always a database of its own, never the cluster's default one); without them the option reports that it is not set up.

## Resumable answers

When the same database is configured, each request carries a random stream key. The response is copied into a short-lived replay buffer (`streams` collection, 10 minute expiry, 1 MB cap) and keeps running after the client disconnects (kept alive with `waitUntil`), so a reload or dropped connection mid-answer resumes from `GET /api/coach/stream`. Stop aborts the run through `DELETE` on the same route; when another instance is running it, a flag in the database stops it within a few seconds. Without the database, requests behave as before and abort with the connection.

## Real-audio and real-image tests

Neither the tuner nor the chord listener is judged on synthetic tones. With a folder of single-note recordings of a real acoustic guitar (tonejs-instruments' `guitar-acoustic` WAVs, licensed CC-BY 3.0; not in this repo):

```bash
AUDIO_DIR=/path/to/guitar-acoustic npx vitest run tests/real-audio.test.ts tests/real-chords.test.ts
```

Strummed chords are built by mixing real notes 15 to 35 ms apart. Results while tuning: right root 54 of 88 and exact name 31 before, 80 and 70 after (the true chord is in the top three for 85); the tuner tracker has no octave errors and 96 percent of readings within 5 cents. The tuner was also run on recordings of a nylon guitar, an electric guitar and an electric bass (same sample set): no octave errors on any, and 88, 93 and 83 percent of readings within 5 cents (most of the misses are steady offsets in individual samples). That run found that the detector's 35 Hz floor misreads notes below it, so the floor now sits just under the instrument's lowest string (about 25 Hz for a 5-string bass). Two limits remain: seventh chords can read as triads when the seventh string is quiet, and sus4 shares notes with an inverted sus2.

For photos, `tests/live/charts.live.test.ts` sends public-domain chord diagrams (Wikimedia Commons) to the coach and scores whether the frets it writes down match the diagram (`CHART_DIR=/path LIVE=1`). With the transcribe-first instruction it wrote a reading for 20 of 20 and was right for 9 of 20; spelling out how to read the grid (columns are strings, wires are frets, thick bar is the nut) raised that to 14 of 20 in one run (a second run was cut short by an upstream outage), which is why the reading is shown as an editable card.

## Checks

```bash
npm run typecheck
```

```bash
npm test
```

Unit tests cover spelling, chord and scale construction, diatonic harmony, related keys, chord identification, voicing validity on every quality and root, and the pitch and chord detectors on synthetic audio.

The live eval sends 23 tasks (including quizzes, a follow-up turn, a Spanish question, drop D and two injection attempts) to the real coach and checks tool calls and answers deterministically. It needs the `.env` above:

```bash
LIVE=1 npx vitest run tests/live/coach.live.test.ts
```

`EVAL_MODELS=a,b` runs each model on its own; `EVAL_REPEAT=n` repeats every task.

## Layout

```
app/            Next.js App Router: page, layout, global styles, /api/coach
components/     Workbench shell, Fretboard, Keyboard, Explorer, Playground, coach, listen and practice panels
lib/theory/     notes, chords, scales, instruments, voicing search
lib/audio/      synth, sampled voices, pitch and chord detection
lib/playground/ score model, note and tab text, player, starter pieces, MIDI files, arranging for an instrument, the public-domain library
public/samples/ instrument samples (CC BY 3.0, see CREDITS.md)
lib/agent/      coach loop, tools, instructions, model chain, workspace schema
lib/progress/   on-device practice history
tests/          unit tests and the live eval
```

## Licence

See [LICENSE](LICENSE).
