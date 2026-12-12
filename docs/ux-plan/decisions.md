# Decisions

- 2026-12-12: Priorities come from a walkthrough as a first-time visitor (phone 375 × 812 and laptop 1366 × 900), not from a feature wish-list; regressions first, then anything that blocks a first success, then consistency.
- 2026-12-12: The instrument row in the Playground is hidden while a piece is open in Learn a piece; the top bar still changes the instrument.
- 2026-12-12: The learning path's Teach me sends at once; the plan request on Practice still fills the box, because the learner finishes that sentence.
- 2026-12-12: Starter pieces keep one definition and take a second title for instruments that are not keyboards (for example "C major scale" on guitar).
- 2026-12-12: The tuner's reference notes (CAP-10), check scoping (CAP-08) and the Learn bar regrouping (CAP-09) wait for a later round; this round fixes what blocks a first success.
- 2026-12-12: Round 4. The tuner's reference notes and check scoping are built this round. The Learn bar regrouping (S-ctrl-1) stays in draft: at both sizes the bar already reads Play, the practice mode, then speed and loop, and on a phone it wraps in that order; revisit if a part picker crowds it.
- 2026-12-12: Round 4. A starter exercise may carry a one-line version for string instruments that play one note at a time (not bass, which plays the roots, and not keyboards). The four-chord exercise becomes broken chords there, because holding the top note taught no chords at all.
- 2026-12-12: Round 4. A check is scoped by fields the coach fills on the lesson step (check_scope: strings and highest fret), not by reading the step's words.
- 2026-12-12: Round 5. Chord naming by microphone is a milestone only for guitar, ukulele and piano; bass and bowed strings get a tuning milestone counted from the tuner's in-tune events on open strings.
- 2026-12-12: Round 5. The Playground's instrument row shows on Play only; on Learn a piece and Write and record the top bar's instrument menu is the one control, so the shelf starts with the pieces.
- 2026-12-12: On phones (under 720px, where the neck runs down the page) the chord fingerings show above the neck as one sideways-swiping row; desktop keeps them below in columns. Chosen by the user over leaving the layout.
- 2026-12-12: The app remembers the main area (fretboard.main) and the piece open in Learn a piece (fretboard.playground.open, its title only). A starter piece is rebuilt for the instrument in use; another piece is found again among the kept pieces. Landing on the Fretboard with a piece open shows one Carry on control. Chosen by the product owner after the journey panel.
- 2026-12-12: Until the welcome is answered, the explorer, the top bar's instrument menu and the coach's starters and pieces wait behind it. The coach no longer repeats the Playground's starter pieces. Listen's chord mode is called Chord finder.
