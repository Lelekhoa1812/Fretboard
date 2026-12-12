# Epic: A first step in an empty project
Covers: CAP-15, CAP-17
Initiative: I-1

## Story S-studio-1: Say how to start an empty project
Status: built
Verify: open Write and record with a new empty score; a line names Record on Track 1, the grid and Open; the track says "0 notes" with no Clear; after one note it says "1 note" with Clear, and the line is gone.
Depends on: none

## Story S-studio-2: New projects and starter pieces on the chosen instrument
Status: built
Verify: with Guitar chosen, open Write and record; the empty project's track is Guitar and the hint says "play the guitar"; switch to Cello and the empty track becomes Cello; open Ode to Joy and the first track is Guitar (or the chosen instrument) with the piano part the app plays; a project with notes keeps its tracks when the instrument changes; on bass the title reads "Ode to Joy (4-string bass)".
Depends on: S-studio-1

## Story S-studio-3: Recording on a phone happens where the instrument is
Status: built
Verify: at 375x812 press Record on Track 1 in Write and record; the page brings "Play track 1 on the guitar" and the strings into view with a Stop recording button beside the heading; play two notes, press that Stop, and the track reads "2 notes"; the message "Recorded 2 notes on Track 1" offers Play it back, which plays the take from where it started.
Depends on: S-studio-1
