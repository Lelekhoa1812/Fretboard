# Learner journey audit, 2026-12-12

Measured in the browser on the preview build of commit 21dee6c, at 375x812 (phone) and 1366x900 (desktop), from a clean visit and from a returning visit. Every number below comes from a browser measurement or a file:line; nothing here is a learner study.

## The journey, stage by stage

| Stage | What the learner sees now | Taps on a phone | What gets in the way |
| --- | --- | --- | --- |
| 1. Land (first visit) | Welcome card: "What do you play?", 8 instrument chips, three paths (Play it now, Learn a piece, Learn the basics) and "Just explore the fretboard" | 0 | On desktop the card shares the screen with the Fretboard explorer and the coach's 4 starters and 4 piece cards: 59 controls in view at once |
| 2. Choose an instrument | Chips on the welcome card; the top bar's menu; Settings | 1 | Three places offer the same choice; Settings repeats Instrument and Tuning |
| 3. Hear something | Just explore, then Hear it | 2 | The first Fretboard screen has 31 controls above the fold (4 views, 2 label modes, 12 roots, quality, hand position, Hear it, chord tones) |
| 4. Learn a piece | Learn a piece, a piece, Play | 3 | On desktop the coach lists the same four pieces beside Learn a piece: two "Ode to Joy" buttons in view at once |
| 5. Write and record | Playground, Write and record, Record | 3 | Fixed earlier: Record brings the instrument into view with Stop beside it, then Play it back |
| 6. Ask the coach | Coach, a starter | 2 | Coach's empty state repeats the "Play now" piece list (100 words above the fold on a phone) |
| 7. Tune (Listen) | Listen, a string | 2 | None found |
| 8. Practice | Five path units, each with a "Teach me" button | 2 | Practice has the most words above the fold (156); the "Teach me" buttons share one accessible name |
| 9. Come back days later | Lands on Fretboard; Playground remembers its last tab | 3 or more to reach the open piece | Nothing records the main area or the open piece; no "carry on" anywhere |

## Defects found

1. **No way back in.** A reload after opening Ode to Joy lands on Fretboard with the piece closed. Storage keeps the Playground tab but not the main area or the piece.
2. **The same choice twice in view.** On desktop, the coach's piece cards repeat Learn a piece beside it; the instrument can be picked in three places.
3. **A crowded first screen on desktop.** The welcome card competes with the explorer and the coach (59 controls).
4. **Repeated accessible names.** "Teach me" six times on Practice; "Chords" twice when Listen sits beside Playground Play or Write and record. No other duplicates on the screens scanned.
5. **A long Quality menu** (39 options) — but it is one control, and hearing a chord never needs it, so it is not on the path to a first sound.

## How this was judged

A five-hat panel (facts, risks, benefits, ideas, learners on a bad day) judged four candidate changes in `.goal-loop/panel-journey/`. The ledger and the decision there keep every disagreement; the recommendation is the orchestrator's, and the product owner accepts or rejects it.

## After the changes (same build checks, 2026-12-12)

- First visit, desktop: 27 controls in view (was 59); the welcome card is the only thing to act on. Phone: the card fills the first screen.
- Coming back: a reload reopens Ode to Joy in Learn a piece with no taps, on desktop and phone. Landing on the Fretboard with the piece open shows "Carry on with Ode to Joy" (one tap).
- Duplicate accessible names: none across Fretboard and Playground (Play, Learn a piece, Write and record) with Coach, Listen or Practice at 1366x900 (was 'Teach me' x6 and 'Chords' x2).
- Second sweep: phone Fretboard 21 controls in view (was 23) with the Names/Degrees row moved to Settings; Practice 89 words above the fold (was 156); the coach's intro is one sentence (the coach's own pieces now fill the space, so its words above the fold stay about 100). Settings no longer repeats the instrument. The Keys view's seven "Show" buttons are named by chord.
- Third sweep: an empty Write and record project shows one primary action (Record) and Tempo and Click, with the rest behind More timing. The coach's first screen has 63 words (was 103). A keyboard-only walk found focus dropped onto the page after a welcome choice, after opening a piece and after "← Pieces"; each now lands on the next thing.
- Fourth sweep: phone Chords neck starts at 570px (was 675; about 180px of neck in the first screen, was 75). Lessons resume at the step reached, from the Fretboard's Carry on or Practice's Carry on.
- Fifth sweep: the QA walk on phone (violin) and desktop (piano) covered welcome, Play, Learn a piece, Write and record, Coach, Listen and Practice with no console errors. It found one wording defect (a guitar-style chord starter on violin and bass) and one layout defect (a three-line bowed note pushing the neck to 636px); both are fixed.
- Live coach QA: guitar (C shape and fingers), bass (C, E and G string and fret), piano (C4 E4 G4 with fingers 1, 3, 5) and a cello lesson card were correct. Violin double stops named the wrong fingers and a note outside the chord; fixed by sending the fingers and double stops with the chord, then re-asked and correct.
- Live coach QA, second pass: ukulele A minor pentatonic (receipt showed the internal id "pentatonicMinor", and the answer talked about a low A string the ukulele does not have; fixed and re-asked, correct), viola D major one octave (correct fingers), 5-string bass I–IV–V in E using the low B (correct strings and frets).
- Dark theme and tablet pass: AA contrast scan clean on every section at 768x1024 and 1024x768 (piano keys and the Playground stage are deliberately fixed colours). Found and fixed: the tablet welcome sat at the top with 60% of the screen empty; Practice's level picker touched the Learning path heading. Coach on songs and tabs: Let It Be on ukulele gave chords only, no lyrics, credited source; the picking pattern's T, t and p had no key (fixed). Seven Nation Army on bass from Songsterr showed guitar picking letters, guitar chord shapes and 'to fit the guitar', and the coach named wrong strings for the riff and a 'Wait for me' mode the card lacks (all fixed and re-asked).
- Production re-check of the bass tab found the coach writing the riff itself as a pasted tab ("Your tab · Main Riff") and listing practice steps the card lacks; closed with a server-side check that a pasted tab is the user's, then re-asked locally: a credited Songsterr tab and correct string and fret facts.
- Bass song part: coach named a guitar '6th string' and a wrong Am root; closed with bassPositions on show_song and open-string preference; local re-ask of Let It Be named C A3, G E3, Am A open, F E1, all correct.
- Live coach on more instruments: cello D major (D0 E1 F♯3 G4, A0 B1 C♯3 D4) and piano F major (F4 A4 C5, 1-3-5; first inversion A4 C5 F5, 1-2-5) correct; 5-string bass E minor pentatonic had an unplayable fingering over frets 0 to 5, fixed and re-asked locally.
- Phone pass (375x812, light and dark): all five sections, Playground tabs, an open piece, Settings sheet, welcome and a coach song card scanned; two findings fixed (off-beat counts 4.28:1 in light; 'computer keys' copy on a phone). Wide rows (keys, instruments, fingerings, neck) scroll in their own strip with a visible cut-off; the 22px logo link passes the spacing exception.
- Live coach on viola (C major, alto clef), drop D and ukulele song: viola correct; drop D gave an alternative D5 that was really D-G-C (the coach retold x-5-7-7 as a barre); Riptide on ukulele described G to C with guitar fingers and the card header said 'sounds in Am, capo 1'; a repeat drill card; the shape checker flagged a correctly named G5. All fixed and re-asked locally.
- Live coach on DADGAD (Dsus4 open, G 5 2 0 0 2 0: correct) and baritone ukulele: production C card showed a fret-8 shape and the G card drew dots below the diagram. Fixed; re-asked locally: G 0003, C 2010, D7 0212 with the right fingers.
- Live coach on a piano song (Let It Be, beginner): left-hand roots right, but it called voice-led inversions 'root position chords with fingers 1, 3 and 5'. Fixed with the part's own chord facts; re-asked locally and every chord, inversion and finger matched the card.
- Live coach on ear training ('tell a major third from a minor third'): the quiz offered perfect 4th, octave, minor 3rd and perfect 5th, no major 3rd. Fixed with a focus on the confused sounds and nearest-neighbour choices; re-asked locally: major 3rd vs minor 3rd only, grading moves on.
- Production baritone answer said 'leave the D and E strings open' for C while fretting the D string at 2. Added an open-and-fretted check to the answer review.
- Production baritone answer gave C with the index finger on two strings and D7 as index, index, middle. Chord facts now carry each stop's finger.
- Live eval, 16 questions on bass, ukulele, violin, viola, cello and piano: 14 passed the automatic judge, but reading the transcripts found more. Viola middle C was placed on the C string with fret counts read as fingers; a bass part for Stand By Me played the capo shapes instead of the sounding chords, and the coach then wrote chords of its own over the tool's; a cello arpeggio skipped a note; piano scale fingers came from memory; a ukulele strum answer was empty and a plan repeated a wrong shape. Fixed with ordered note lists with octaves, a bowed fretboard_notes that gives fingers, sounding chords for every capo-less instrument, the clef facts, piano scale fingers, a loop that lets a chips-only step write its answer, and the engine's own shape in a shape correction.
- Live eval round 4 and 5, 25 questions twice each on bass, ukulele, violin, viola, cello and piano: reading the transcripts against the tool results found a clef answered from memory, a bass part in the wrong key for a capo song, a chord legend taken as the first bars, raw LaTeX and a half answer cut off by the provider. Fixed with read_staff, sounding chords, a chord-legend check, creditableCapo and a from-memory disclosure; the judge gained checks for each.
- Live eval, targeted re-ask after the second repair round (bass groove, piano chords and scale, ukulele strum and plan, bass scale, violin and cello): 20 of 20 passed the judge and each answer matched its tool facts. A bass groove no longer says strum, a piano chord answer gives fingers, and a bass tab is called a guitar tab played on the bass, with the highest fret taken from the placed tab.
- Live coach on a bass tab for Stand By Me, and the library's Ode to Joy on violin: the bass line sat up at fret 12 with a 'quick shift between fret 2 and fret 12', and the violin card played 16 notes in the first phrase against 15. Fixed: the guitar tab's bass notes drop an octave on a bass, and the top-line extraction ignores an inner voice that starts under a held note. Checked in the app: the violin card's fingers read 1 1 2 3 3 2 1 for B B C D D C B.
