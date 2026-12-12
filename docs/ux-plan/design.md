# Shared design decisions

## One instrument, read from the workbench state
- Serves CAP-05, CAP-06
- Every surface reads `state.instrument` and changes it only through `instrumentPatch`. A surface that builds new content (a starter title, a new project's first track) takes its instrument from there, never from a default of its own.

## Feedback is text first, then colour
- Serves CAP-01, CAP-04, CAP-08
- What the learner played or must play is said in words (a polite live region), with colour on the neck as a second cue. Colour alone fails colour-blind learners, and on a phone the neck may be partly hidden.

## Phone layout budget for Learn
- Serves CAP-04, CAP-09
- On a phone, the vertical order is: piece title, Play with the mode, the status line, the highway, the neck. Anything else (speed, loop, part, instrument) sits after the neck, or folds into one row. The instrument row is hidden while a piece is open: the piece was arranged for one instrument, and the top bar still changes it.

## Lessons start from data the app holds
- Serves CAP-02, CAP-03
- The learning path sends a plain request by title. The unit id stays out of the learner's words: titles are unique within an instrument's path, and the coach is given the curriculum by title.
