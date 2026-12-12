# Epic: A journey that picks up where it left off
Covers: CAP-20, CAP-21
Initiative: I-1

Chosen by the product owner on 2026-12-12 after the five-hat panel in .goal-loop/panel-journey (decision.md). The measurements are in docs/ux-plan/journey-audit.md.

## Story S-journey-1: Reload reopens the piece and the place
Status: built
Verify: open Playground > Learn a piece > Ode to Joy and reload: the Playground opens on Learn a piece with Ode to Joy open (no taps), at 1366 wide and at 375. Switch to Fretboard and reload: the Fretboard shows "Carry on with Ode to Joy", and one tap opens the piece. Change the instrument to Piano with the piece open: the piano version opens. Press "← Pieces" and reload: no Carry on line.
Depends on: none

## Story S-journey-2: The welcome is the one first step
Status: built
Verify: in a fresh browser at 1366x900 the first screen shows the welcome card, with no Fretboard explorer below it, no instrument menu in the top bar and no coach starters or piece cards (27 controls in view, down from 59). At 375x812 the card fills the first screen. "Just explore the fretboard" brings back the explorer and the top bar's instrument menu.
Depends on: none

## Story S-journey-3: Every control has its own name, and no choice repeats
Status: built
Verify: the coach's empty state has no "Play now" piece list (Learn a piece holds those pieces). In Practice each lesson button is named "Teach me: <lesson>" to a screen reader. Listen's tabs read Tuner and Chord finder. A scan of visible controls at 1366x900 across Fretboard and Playground (Play, Learn a piece, Write and record) with Coach, Listen and Practice finds no two with the same accessible name.
Depends on: none

## Story S-journey-4: Settings holds only what the top bar does not
Status: built
Verify: at 1366x900 Settings lists Sound, Accidentals, Label notes with, Frets shown and Left-handed neck (no Instrument, no Tuning: the top bar has both). At 375x812 Settings starts with Tuning (the top bar has room for the instrument only) and has no Instrument. Choosing Degrees (1, 3, 5) in Settings labels the neck and the Playground with degrees.
Depends on: none

## Story S-journey-5: A shorter first Fretboard screen, and shorter intros
Status: built
Verify: at 375x812 after "Just explore the fretboard" on guitar, the Fretboard has no Names/Degrees row above the title, and 21 controls are in view (was 23). Practice shows the goals of the next lesson only, and no "In order." or "Teach me opens…" line (89 words above the fold, was 156). The coach's intro is one sentence ending "against the fretboard" on guitar, "the keys" on piano and "the fingerboard" on violin.
Depends on: none

## Story S-journey-6: Note and chord buttons are named as they are said
Status: built
Verify: a screen reader hears the Fretboard's root and note buttons as "D flat", "E flat" and so on, and the Keys view's row buttons as "Show Em" and "Add Em to progression"; a duplicate-name scan of Chords, Scales, Keys and Notes with Coach, Listen or Practice at 1366x900 finds none.
Depends on: none

## Story S-journey-7: A tablet's welcome sits in the middle, and Practice spaces its sections evenly
Status: built
Verify: at 768x1024 on a first visit, the welcome is centred in the space between the top bar and the bottom navigation rather than at the top of an empty screen; on Practice there is a 24px gap between the level picker and "Learning path". In dark theme at 768x1024 and 1024x768, a WCAG AA contrast scan of Fretboard (all four views), Playground (all three tabs and an open piece), Coach (with a lesson card), Listen, Practice and Settings finds no text below AA.
Depends on: none

## Story S-journey-8: Phone, light and dark, every surface is readable and fits
Status: built
Verify: at 375 by 812 in light and dark theme, every section, the Playground's Play, Learn a piece and Write and record tabs, an open piece, the Settings sheet, the first-visit welcome and a coach song card pass AA contrast with no page overflow (wide rows scroll in their own strip). The welcome's play hint reads "Tap, click or type the notes", not "computer keys", and the song card's off-beat counts use --ink-2.
Depends on: none
