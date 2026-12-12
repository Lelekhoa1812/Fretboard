# Epic: Chord shapes the coach describes truly
Covers: CAP-16
Initiative: I-1

## Story S-coach-9: Ukulele and drop D shapes are named and fingered as players learn them
Status: built
Verify: on ukulele, chord shapes use method-book fingers (C 0003 ring finger, Am 2000 middle, G 0232 as 1-3-2); a song card says "sounds in B♭m, capo 1" for Am-G-C-F with capo 1 and a stated Am, and the coach describes a change only from show_song's changes facts; one drill card per chord pair per answer. In drop D the fourth string is "D" (not "high D"), each fretted stop names its note ("A fret 5 (D)"), and "G5 (5 5 5 x x x)" is checked as G5 (tests/instrument-songs.test.ts, eval-fixes.test.ts, teaching.test.ts, shapes.test.ts).
Depends on: none

## Story S-coach-10: A baritone ukulele gets the shapes baritone players learn
Status: built
Verify: on ukulele with Baritone (D G B E) tuning, ask "How do I play G, C and D7, with fingers?": the cards show G 0003, C 2010 and D7 0212 at the nut, the coach names the same fingers, and no dot falls outside a chord diagram (tests/instrument-songs.test.ts).
Depends on: none

## Story S-coach-12: The coach is caught calling a fretted string open
Status: built
Verify: an answer sentence such as "leave the D and E strings open, and place your middle finger on the second fret of the D string" (baritone ukulele) makes the app ask the coach for a one-line "Correction:"; a sentence that names a different E string, or compares two shapes, does not (tests/guards.test.ts).
Depends on: none

## Story S-coach-13: Every chord fact names the finger on each fretted string
Status: built
Verify: on ukulele with Baritone tuning, lookup_chord for C returns "D fret 2 (E, middle finger), G open, B fret 1 (C, index finger), E open", and the coach's answer gives the same fingers, never one finger on two frets (tests/eval-fixes.test.ts).
Depends on: none
