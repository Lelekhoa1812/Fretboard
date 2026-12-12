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


## Story S-coach-fingers-3: A bowed chord's fingers and double stops come from the app
Status: built
Verify: on violin, Chords, C, ask the coach "How do I play C as double stops?". The answer pairs C (finger 3, G string) with E (finger 1, D string), or G (finger 3, D string) with C (low 2, A string), and never names a note outside the chord. The show_on_fretboard result for a chord on a bowed instrument carries firstPosition and doubleStops; on guitar it carries neither (tests/instrument-fit.test.ts).
Depends on: none
