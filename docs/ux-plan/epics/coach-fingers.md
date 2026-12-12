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

## Story S-coach-5: Song and tab cards fit the instrument they are shown on
Status: built
Verify: on bass, ask the coach for a tab of a song (for example "find me a tab for Seven Nation Army and teach me the bass line"). The tab card shows no picking letters (p, i, m, a) and no chord diagrams, its practice steps are "Two bars slowly" and "Whole piece", and an octave note says "to fit your instrument". Any note the coach names agrees with its string and fret, and it names only the card's own controls (never "Wait for me"). On ukulele, a picking pattern such as Ballad arpeggio shows a key under the grid ("T thumb on the root · p fingers pluck · t thumb on the next string"); a strum of arrows shows none (tests/rhythm-key.test.ts, tests/tab.test.ts).
Depends on: none

## Story S-coach-6: A tab the coach shows as "yours" is one the user really gave
Status: built
Verify: on bass, ask for a song's tab and bass line. The card is a credited tab from Songsterr (or a link the user gave), never "Your tab" holding a riff the coach wrote itself; show_tab refuses a pasted tab whose fret lines are not in the user's messages and points the coach at the guitarTabs link instead (tests/tab.test.ts, "a pasted tab must be the user's"). The coach refers to "the steps on the card" without listing steps the card lacks.
Depends on: none

## Story S-coach-7: A song's bass part names only real bass strings and frets
Status: built
Verify: on bass, ask the coach to teach a song (for example Let It Be). show_song returns bassPositions for the song's chords and each level's opening notes with string and fret from the card itself, a root at the same pitch prefers the open string (Am: root A on the A string, open), and the answer names no guitar string such as "6th string" (tests/instrument-songs.test.ts and tests/instrument-fit.test.ts).
Depends on: none

## Story S-coach-8: A scale wider than the hand gets fingers a hand can play
Status: built
Verify: on 5-string bass, ask for E minor pentatonic low down. byString for frets 0 to 5 puts the hand in second position (fret 2 finger 1 to fret 5 finger 4) and never gives a finger above 4; the coach repeats those fingers (tests/instrument-fit.test.ts, "a window wider than the hand"). Cello D major and piano F major answers were checked correct with no change.
Depends on: none

## Story S-coach-9: Ukulele and drop D shapes are named and fingered as players learn them
Status: built
Verify: on ukulele, chord shapes use method-book fingers (C 0003 ring finger, Am 2000 middle, G 0232 as 1-3-2); a song card says "sounds in B♭m, capo 1" for Am-G-C-F with capo 1 and a stated Am, and the coach describes a change only from show_song's changes facts; one drill card per chord pair per answer. In drop D the fourth string is "D" (not "high D"), each fretted stop names its note ("A fret 5 (D)"), and "G5 (5 5 5 x x x)" is checked as G5 (tests/instrument-songs.test.ts, eval-fixes.test.ts, teaching.test.ts, shapes.test.ts).
Depends on: none
