# Epic: Fingers the coach can be trusted on
Covers: CAP-16
Initiative: I-1

## Story S-coach-1: Fretting fingers 1 to 4 in lesson steps
Status: built
Verify: start the "Know your neck" lesson three times; no step text names a finger above 4.
Depends on: none

## Story S-coach-2: Cello and bass positions come from the app, not the model's memory
Status: built
Verify: on cello ask "Teach me the D major scale on the D string": the answer gives open D, E 1, F♯ 3, G 4 (a semitone per finger); on violin the same gives E 1, F♯ 2, G 3; on 4-string bass ask "Teach me a simple bass line for G to C": G at the E string fret 3 with D at the A string fret 5, C at the A string fret 3 with G at the D string fret 5.
Depends on: none


## Story S-coach-3: A bowed chord's fingers and double stops come from the app
Status: built
Verify: on violin, Chords, C, ask the coach "How do I play C as double stops?". The answer pairs C (finger 3, G string) with E (finger 1, D string), or G (finger 3, D string) with C (low 2, A string), and never names a note outside the chord. The show_on_fretboard result for a chord on a bowed instrument carries firstPosition and doubleStops; on guitar it carries neither (tests/instrument-fit.test.ts).
Depends on: none

## Story S-coach-4: A fretted scale's strings and frets come from the app, and receipts name scales as learners do
Status: built
Verify: on ukulele, ask the coach "Show me the A minor pentatonic scale in first position and tell me which fingers to use." The receipt reads "Put A minor pentatonic on the fretboard" (not "pentatonicMinor"), and the answer names only G, C, E and A strings with A at fret 2 on G, D at fret 2 on C, G at fret 3 on E and C at fret 3 on A, with one finger per fret (finger 2 at fret 2, finger 3 at fret 3, never a contradicting rule), and never calls the high G string the lowest. The show_on_fretboard result for a scale on a fretted instrument carries byString; on piano it does not (tests/instrument-fit.test.ts).
Depends on: none

## Story S-coach-8: A scale wider than the hand gets fingers a hand can play
Status: built
Verify: on 5-string bass, ask for E minor pentatonic low down. byString for frets 0 to 5 puts the hand in second position (fret 2 finger 1 to fret 5 finger 4) and never gives a finger above 4; the coach repeats those fingers (tests/instrument-fit.test.ts, "a window wider than the hand"). Cello D major and piano F major answers were checked correct with no change.
Depends on: none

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
