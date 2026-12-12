# Epic: Coach cards that fit the instrument in hand
Covers: CAP-06, CAP-18
Initiative: I-1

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

## Story S-coach-11: A piano song names the chord shapes its card plays
Status: built
Verify: on piano, ask "Teach me Let It Be by the Beatles on piano, I am a beginner": the coach names C4 E4 G4 in root position (1 3 5), B3 D4 G4 in first inversion (1 2 5), C4 E4 A4 in first inversion (1 2 5) and C4 F4 A4 in second inversion (1 3 5) over C3, G2, A2 and F2, matching the card, and never calls them all root position (tests/instrument-songs.test.ts).
Depends on: none

## Story S-coach-16: A song part plays the chords as they sound, and starts on music
Status: built
Verify: on bass, ask for Stand By Me (the sheet is written with a capo): the part's chords are B, G♯m, E and F♯ (not the capo shapes A, F♯m, D) and its opening notes read "G♯", never "A♭"; a headerless block of chords the rest of the song never plays is left out, so the part does not open on them (tests/instrument-songs.test.ts; live eval case bass-song).
Depends on: none
