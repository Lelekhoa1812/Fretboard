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
