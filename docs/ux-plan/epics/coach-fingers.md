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

## Story S-coach-14: A bowed scale or arpeggio is taught in order, with octaves and fingers
Status: built
Verify: on cello, ask "How do I play a C major arpeggio?": the tool facts list C2 open, E2 finger 3, G2 open, C3 finger 4, E3 finger 1, G3 finger 4, C4 finger 2 (middle C) in that order and the answer skips none; ask for a G major scale: it starts on the open G string (G2) and ends on G3 after eight notes; on viola ask where middle C is: the answer says the G string, finger 3, and does not count along the C string (tests/instrument-fit.test.ts; live eval cases cello-arpeggio, cello-g-scale, viola-clef).
Depends on: none

## Story S-coach-15: Piano scale fingers come from the app
Status: built
Verify: on piano, ask "How do I play a G major scale with the right fingering for both hands?": the answer's fingers match lookup_scale's pianoFingering (right hand G 1, A 2, B 3, C 1, D 2, E 3, F♯ 4, G 5; left hand G 5, A 4, B 3, C 2, D 1, E 3, F♯ 2, G 1); for a scale with no stored fingering the coach gives none (tests/instrument-fit.test.ts).
Depends on: none

## Story S-coach-17: A clef question is answered from the instrument's own clef
Status: built
Verify: the coach's clef and ledger-line facts come from the read_staff tool (clef lines and spaces, where middle C is written, and the instrument's own clef text), never from memory. On viola, ask how to read alto clef: the answer says the middle line is middle C and the lines are F A C E G; on cello, ask which clefs it reads: bass clef, tenor clef for higher passages and treble for the highest, with middle C on the first ledger line above the bass staff (live eval cases viola-clef, cello-clef).
Depends on: none
