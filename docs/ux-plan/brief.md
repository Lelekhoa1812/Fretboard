# Brief: the third learner-experience round

## Restated goal

Make Fretboard feel like a teacher, not a toolbox: a learner who opens it should play something, hear and see what they played, and know the next step, on a phone as well as a laptop. The work this round comes from walking the app as a first-time visitor (phone 375 × 812 and laptop 1366 × 900) and fixing what got in the way. New features, accounts and analytics are out of scope. Asked for by the user: keep judging the design harshly and improve it. Inferred: phones matter as much as desktop, and lessons should start at once. The question that would shift the plan most: which instrument do most learners bring? The plan assumes guitar first, every instrument supported.

## Problem

Third pass, after the welcome and the one-instrument change (dcd375b). Walking the app as a beginner showed:

- **A new regression.** The Copy / Try again / Helpful / Not right buttons under every coach answer look like red error boxes. A CSS selector list was split by mistake in dcd375b.
- **Teach me does not teach.** On Practice, "Teach me" only fills the coach's message box with `Teach me the lesson "Know your neck" (unit b1-neck).` The learner must find Send. Then they wait about 15 seconds on "Thinking…", and the lesson card opens scrolled to its middle.
- **Play is silent about what you played.** A pad sounds, but nothing says which note it was. Two pads together give no chord name, though the app can name chords.
- **Learn a piece does not fit a phone.** With a piece open, the neck you play on starts below the fold. In Wait for me, the "Play E to go on" line and the lit pad are never on screen together with the controls.
- **The welcome hides five instruments.** At 375 px, the instrument row scrolls sideways: Ukulele, Violin, Viola, Cello and Piano are off-screen, with nothing to show they exist.
- **Guitar is not followed everywhere.**
  - The guitar shelf offers "C major scale, hands together".
  - Write and record starts a guitarist on a Piano track.
- **A check does not match its step.** The step "The low E string" was checked with "Which note is on string 4 at fret 2?".

## Users

Self-taught beginners and improvers on guitar, bass, ukulele, violin, viola, cello and piano. They often use a phone propped on a music stand, sometimes a laptop. Most have 10–30 minutes and little theory.

## Goals

- Every way into a lesson starts the lesson, with one tap.
- Whatever you play is named: the note, and the chord when there are several.
- Learn a piece works on a phone without scrolling between the music and the neck.
- Every screen follows the instrument the learner chose.
- No regressions: the message actions look like quiet actions again.

## Non-goals

- Accounts, server-side progress and analytics.
- A rebuilt lesson engine. Lessons stay coach-generated cards. Only how they start and scroll changes.
- New instruments or new sounds.

## Sources

- Walkthrough on 2026-12-12 on a local production build (`next start`, port 3123), with a fresh origin (127.0.0.1) to act as a first visit.
- Code read:
  - `components/Workbench.tsx`, `components/Welcome.tsx`
  - `components/playground/{Playground,PlayMode,PlayNeck,LearnMode,Studio}.tsx`
  - `components/coach/{CoachPanel,LessonCard}.tsx`, `components/practice/PracticePanel.tsx`
  - `lib/playground/pieces.ts`, `lib/quiz/generate.ts`, `lib/lessons/curriculum.ts`
  - `app/globals.css`
- The earlier critiques recorded in `docs/playground.md`.

## Size and risk

An initiative with five epics. Each epic is small (one to three stories, each under 300 changed lines). The risk is low: every change is on the client and reversible, and nothing touches data or the coach's prompts except the wording of one request. The biggest risk is layout on small phones, which is checked at 320, 375 and 1366 px.
