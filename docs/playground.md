# The Playground: what it is for and how it is built

## The problem with the first version

The first Playground put one score editor on screen and every feature around it at once: a title
field, an Open menu, Save, Download and Import, a transport with Record, tempo, speed, metre, click
and loop, three practice modes, three views (falling notes, a note grid, a text editor), a track
list with instrument and sound per track, an instrument panel and a computer-keyboard panel.

Someone who came to play an instrument met a piece of music they had not chosen (Twinkle), two
coloured tracks, and twenty controls. Nothing said what to do first. The features were reasonable
one by one; the screen had no first step.

## Who comes here, and what they want

| Job | How often | What they expect | Products that do it well |
| --- | --- | --- | --- |
| **Play an instrument now**: hear a violin, try a chord, noodle on a piano | Most visits | Pick an instrument, it fills the screen, it plays at the first touch or key press | GarageBand (instrument browser, then the instrument fills the screen), Chrome Music Lab, virtualpiano.net |
| **Learn a piece**: follow notes until they can play it | Often, and every time the coach sends a piece | Pick a piece, watch it, then play it with the app waiting or keeping time | Synthesia (song list, then practise with hands, speed and wait), Yousician and Rocksmith (notes travel along a highway of strings), Simply Piano |
| **Write or record music**: several tracks, edit notes, save | Rarely, by fewer people | A track editor, recording, a note grid, files in and out | GarageBand tracks view, Flat.io, Noteflight |

The order of that table is the order of the screen. Each job gets its own tab, named in plain
words, and each tab has one main surface:

1. **Play**, open by default: a row of instruments, the chosen one large underneath. The row
   sets the app's one instrument, the same one the top bar, the fretboard, the lessons and the
   coach follow, so the two pickers can never disagree. Notes or
   chords, as GarageBand's guitar and strings offer. A short line says how to play it, and the
   letters of the computer keys are printed on the keys. Record catches what you play so you can
   hear it back or keep it.
2. **Learn a piece**: a shelf of pieces for the chosen instrument (starter pieces, the
   public-domain library, the user's own MIDI files, pieces the coach sent), then a practice
   screen with one control bar: play, speed, Watch, Play along or Wait for me, and which part
   the learner plays. Piano pieces fall onto a keyboard; string pieces travel along a highway
   of strings with the fret or finger on each note, onto the fingerboard.
3. **Write and record**: the multi-track editor, kept for those who want it, without the
   practice controls that belong to Learn.

The instrument chosen in Play is the instrument in Learn, so a violinist picks violin once. It
starts as the instrument chosen for the rest of the app and is remembered.

## Playing from the computer keyboard

Keys are read by position (`KeyboardEvent.code`), so the shape is the same on any layout.

- **Notes on a keyboard instrument**: musical typing (the A row white keys, the row above black
  keys, Z and X octave, C and V velocity, Space sustain), as GarageBand and Ableton do it.
- **Notes on a string instrument**: each row of keys is a string, the number row the highest, the
  keys along a row are frets (or semitones above the open string on bowed strings).
- **Chords on any instrument**: number keys 1 to 7 play the chords of a key, Shift for sevenths;
  on guitar and ukulele as a strummed shape.

The Notes or Chords switch decides the keyboard mapping, so there is one choice, not two.

## Pieces from MIDI files

Standard MIDI files are read in the browser by `lib/playground/midi.ts`: format 0 and 1, pulses per
quarter note, running status, tempo and time signature, note on and off, programme changes for
the sound, percussion channel skipped. A single piano track that spans both clefs is split into
right and left hand at middle C. Limits: 2 MB, 20,000 notes, 32 tracks. Scores can be written back
out as MIDI from the editor.

### The public-domain library

The Mutopia Project publishes more than 2,000 pieces (2,124 in December 2026) typeset from public-domain editions, each with a
MIDI file and a stated licence (public domain, CC BY or CC BY-SA). Its search filters by
instrument (piano, guitar, violin, viola, cello), its robots.txt allows everything, and its files
send no CORS headers, so the app reads them through `app/api/library`:

- `GET /api/library?q=&instrument=&start=` searches and returns title, composer, instrument,
  licence and id.
- `GET /api/library?id=931` takes only a numeric piece id, reads that piece's page on Mutopia,
  follows its own MIDI link (or the movements in its `-mids.zip`, never the LilyPond sources
  in `-lys.zip`), and returns the files with the maintainer and licence. No address from the
  client is ever fetched. A suite's first movement is the file named after the suite
  (`bwv1008.mid` is the Prelude, `bwv1008-1.mid` the Allemande), so it is put first.
- Mutopia's search matches plain letters only ("Fur Elise" finds "Für Elise", "Für" finds
  nothing), so accents are taken off a search before it is sent.

A CC BY or CC BY-SA piece names its maintainer and licence with the piece, as the licence asks.

Many library MIDI files never name their instrument, so they read as piano (General MIDI's
default). A piece the library lists for guitar, violin, viola or cello is treated as written for it,
so a guitar piece keeps its bass and melody on the guitar rather than being cut to its tune. Guitar
music is written an octave above where it sounds and some files keep the written pitch (Sor's
Waltz, Op. 1 No. 2 reaches B5, past the 12th fret); such a guitar piece is moved down an octave
when that fits more of it between the low E and the 12th fret. A duet ("2 Guitars", "2 Violins")
becomes Guitar 1 and Guitar 2: each part is placed on its own instrument, the learner picks a part
("Your part") and the app plays the other on the same instrument; on piano both parts can be taken
together. A MIDI file whose tracks name the same string instrument twice is read as a duet too. In a sample of 14 movements by Giuliani, Sor and Tárrega, 98.6% of the notes land on the
guitar. LilyPond's "guitar:" staff names lose the colon.

### The coach's search

The coach has a `find_piece` tool for the same library, used when someone wants a whole classical
or traditional piece, repertoire for their instrument or a composer's pieces. It takes one to three
plain-word searches (spelling variants as separate searches, since whole words match), searches
the user's instrument first and widens to every instrument when nothing is written for it, and
returns up to eight pieces, one from each search in turn. Its card lists them with their licence
and a Learn button that loads the piece (every movement) in the browser and opens it in Learn a
piece on the current instrument. Copyrighted music is never in the library, and the instructions
say not to search it for modern songs. Searching and loading share `lib/playground/library-server.ts`
with the route; reading MIDI into scores is `lib/playground/library-client.ts`.

### Arranging a piece for the instrument

A piece written for the chosen instrument keeps every part, with strings and frets worked out for
string instruments (a part that already has them, such as a coach part in drop D, keeps them and
its tuning). A piece for another instrument gives the learner its tune (the top line, one note at
a time) and the app plays the rest on piano. Bass takes the lowest line instead.

- **Octave**: the one that fits the most notes; between octaves that fit as well, the one nearer
  the middle of where the instrument plays easily. Guitar music sounds an octave below the page,
  so Für Elise lands in open position (E4 down to A3) rather than at the twelfth fret.
- **Where each note is played**: bowed strings stay in first position with open strings, each
  note labelled with its finger (fret 6 on the D string is a high third finger). Fretted
  instruments follow the hand: the hand covers four frets from the first finger, open strings
  need no hand, and moving the hand or skipping strings costs more the further it goes; the
  cheapest path through all the notes is taken (`placeLine`, a Viterbi search).

## Built

All three tabs are built (`components/playground/`: `Playground`, `PlayMode`, `LearnMode`,
`Studio`, with `useInstrumentInput`, `InstrumentSurface` and `StringHighway`). When a piece is
learned, the typing octave, or the strings under the rows of keys, move to where the piece is
played (`bestOctave`, `bestTop`). The coach sends a piece with the instrument to learn it on;
if the Playground has not been opened yet, the piece waits in session storage until it mounts.

## The first visit and the second critique

A design review (December 2026) walked the app as a first-time learner on a phone and a desktop,
in two separate passes: design judgement, then measured checks. What it changed:

- **A front door.** A first visit opens on "What do you play?": the instruments, then three doors
  (Play it now, Learn a piece, Learn the basics) and a way to just explore the fretboard. Choosing
  any other section retires it. The fretboard now starts on a plain C major chord, not Cmaj7.
- **One instrument.** The Playground used to keep its own instrument, so the top bar could say
  Violin while the Playground played a guitar, and the top-bar tuning did not reach it.
- **Lessons per instrument.** The learning path treated every instrument but bass and ukulele as a
  guitar, so violinists were offered strumming and drop-2 voicings. Bowed strings and piano have
  their own units now, and the path sits at the top of Practice with the level.
- **Phones.** The coach's message box was 46 px wide at 320 px beside its tool buttons; the text
  now has its own row. The instrument stays in the top bar. "Show on the neck" leaves a "Back to
  the coach" button. The left-handed neck's string names sat 63 px from their strings.
- **Feedback while learning.** A wrong note in Wait for me says what it was and which way to go;
  a coach answer cut off by the connection shows as an error with Carry on, not as prose with a
  Helpful button.
- **Measured fixes.** A 3:1 edge for fields and pads (`--edge`), the chosen segment shown by its
  edge and weight as well as its fill, 44 px touch targets that the quiet segmented control had
  been overriding, focus that shows on the coach box, and dark text on the red record button.

## The third round: a first success on any screen

A third walkthrough (December 2026) went through the app as a new visitor, on a fresh browser
profile, at 375 × 812 and 1366 × 900. The plan, its requirements and the stories still to build
are in `docs/ux-plan/`. What it changed:

- **Play names what you play.** Under the instrument, the last note shows with where it was
  played ("B · A string, fret 2"; "position" on bowed strings; the octave on a keyboard). Notes
  struck together, or within a strum's length of each other, show as the chord they make ("Am ·
  A minor: A C E"). Naming lives in `lib/playground/heard.ts`.
- **A chord pad tapped quickly plays the whole chord.** A tap shorter than the strum (about 90 ms
  on six strings) used to cut off the strings not yet reached; they now ring briefly instead.
- **Teach me teaches.** On Practice it sends the lesson request at once, instead of leaving it in
  the coach's box. The unit id the coach needs stays out of what the learner reads. A finished
  answer taller than the view (a lesson card) opens at its start, not its end.
- **Learn a piece fits a phone.** While a piece is open, the instrument row is hidden (the top
  bar still changes it), and the "press a string" hint is left to the piece's own legend. On a
  phone, Play brings the status line, the note highway and the whole neck onto one screen.
- **Every instrument is in sight on the welcome**: the row wraps instead of scrolling sideways.
- **Your instrument everywhere.** The scale exercise is "C major scale, up and down" off a
  keyboard (`pieceOn`), and a new Write and record project starts on a track for your instrument.
- **A regression fixed.** The Copy, Try again, Helpful and Not right actions under each answer
  had taken the red outline meant for a cut-off answer.

## The fourth round: practice that fits the instrument

A fourth walkthrough (December 2026) went through the parts the third round had not judged
closely, as a new visitor who plays violin and then guitar: Listen, Practice, Write and record and
the lesson checks. The plan is in `docs/ux-plan/` (CAP-11 to CAP-13). What it changed:

- **Phone screens stay put.** The practice week row's hidden screen-reader labels were positioned
  against the page rather than the panel that scrolls, so on a phone the whole page scrolled past
  the app and hid the Practice title. The side panels, the coach's conversation, the tab staff and
  the note grid are now positioned scroll boxes.
- **Four chords that are chords.** Arranged for violin, viola, cello, guitar or ukulele, the
  four-chord exercise used to ask for its top note held five times. These instruments now get
  "Broken chords: C, G, Am, F", each chord's notes one after another over the roots the app plays
  (`PieceDef.line`, chosen by `pieceOn`); bass keeps the roots, piano both hands.
- **Tune by ear.** The tuner lists the open strings low to high; tapping one plays its note on the
  instrument's sound for three seconds, and the detector ignores the app's own reference note.
  With the microphone on, the string nearest the note heard is marked.
- **Checks that match the step.** A lesson step can name the strings and the highest fret it
  teaches (`check_scope`), and its check asks only about those.
- **Wording.** Bowed strings say "position" in the touch hint, the note grid says "Tap" on a touch
  screen, and a one-minute day reads "1 minute".

## The fifth round: one instrument everywhere

A fifth walkthrough (December 2026) followed up the three items the fourth round left, then looked
for places where the app still assumed a guitarist or a pianist (CAP-14 to CAP-17 in `docs/ux-plan/`):

- **Milestones a player can reach.** Bass and bowed strings get "In tune" (each open string held in
  tune on the tuner) in place of having the microphone name ten chords; guitar, ukulele and piano
  keep the chord milestone. The plan example suggests something the instrument practises.
- **A first step in an empty project.** Write and record says how to begin (record, write on the
  grid, or open a starter piece), counts "1 note", and offers Clear only when there is something to
  clear.
- **Write and record follows the instrument.** A new or empty project starts on the instrument chosen
  at the top of the page and follows it when it changes; a project with notes is left alone. Starter
  pieces open as Learn a piece gives them: the part for that instrument, with the piano part the app
  plays.
- **Fingers 1 to 4.** A lesson step on a stringed instrument that names "finger 5" is sent back to
  the coach to fix (`badFinger` in `lib/agent/tools.ts`); a pianist's fifth finger is left alone.
- **Words for the instrument in hand.** The chord listener asks a violinist to bow two strings and
  a bassist to play two or three, and says two notes give only a hint; piano is told "on the keys".
  The coach's Notes-view starters name the instrument's own lowest string (or the white keys). The
  learning path gives piano and bowed strings their own words for the shared units (no capo, barre
  or "across the neck"), and violin and cello fingering cards say "position 5" rather than "fret 5".
- **One control for each choice.** The Playground's row of instruments shows on Play only, where
  trying instruments is the point; elsewhere the top bar's menu is the one control, and it shows
  "Bass (5-string)" in full on a 320px phone. Practice starts with the level straight under its
  title and says the beginner path is shown until a level is picked, once. The coach's hands-free
  button reads "Talk" beside the dictation microphone, and on piano the coach says "keys", not "neck".
- **Recording where the instrument is.** On a phone, Record brings the instrument into view, with a
  Stop recording button beside its heading, so a learner plays and stops in one place; the
  "Recorded" message then offers Play it back, from where the take began.
- **Chord shapes before the neck on a phone.** On Fretboard's Chords view, a phone shows the
  fingerings above the neck as one row to swipe, with a count in the heading; choosing one lights
  it on the neck just below. Desktop keeps them under the neck in columns.
- **The coach's words follow the instrument.** When the coach shows a chord or scale, the note says
  "on the fingerboard" for violin, viola and cello, "on the keys" for piano, and "on the fretboard"
  otherwise, and the coach is told the same word. A reply cut short by a dropped connection shows only
  the error's Try again, not the buttons for rating or copying an answer.
- **Fingers and frets from the app.** When the coach shows a scale on violin, viola or cello, it gets
  each note's first-position finger from the instrument's own spacing (a cellist's fingers a
  semitone apart), and on bass a progression comes with each chord's root and fifth, string and
  fret. The coach is told to use those, not its memory.
- Coming back: the app reopens the main area and the piece left open in Learn a piece (a starter piece in the version for the instrument in use). Landing on the Fretboard with a piece still open offers "Carry on with <piece>".
