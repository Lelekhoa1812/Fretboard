# Credits

## Instrument samples

The recorded instrument sounds in `public/samples/` come from
[tonejs-instruments](https://github.com/nbrosowsky/tonejs-instruments) by Nicholas Brosowsky,
licensed under [Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/).

That collection gathers its recordings from these sources, as listed in its `sample-source-info.txt`:

| Instrument | Source |
| --- | --- |
| Piano, violin, contrabass, flute, harp, organ, trumpet, xylophone | Versilian Studios Chamber Orchestra 2 (VSCO 2) |
| Cello | Freesound, "real cello notes" by flcellogrl |
| Acoustic guitar | University of Iowa Electronic Music Studios |
| Classical guitar | Freesound, "classical guitar multisampled" by quartertone |
| Electric guitar, electric bass, saxophone | Karoryfer Samples |

Changes made for Fretboard: every few semitones were kept (the app re-pitches between them),
leading silence was trimmed, each note was cut to three to five seconds with a fade-out, and
the files were re-encoded as 64 kbit/s mono MP3. The viola voice borrows from the violin and
cello recordings, since the collection has no viola.

## Starter pieces

The Playground's pieces are public domain (Beethoven's "Ode to Joy" theme and the opening of
"Für Elise", the traditional "Twinkle, Twinkle, Little Star") or exercises, written out for the
app; their left-hand parts are simple accompaniments.

## Public-domain library

"Learn a piece" searches and loads pieces from the [Mutopia Project](https://www.mutopiaproject.org),
whose volunteers typeset music from editions that are out of copyright. Fretboard reads Mutopia's
search pages and MIDI files on request through its own server (`app/api/library`) and keeps
nothing beyond a short cache; it does not copy the collection.

Each piece carries its own licence, chosen by the volunteer who typeset it: most are public
domain, some are Creative Commons Attribution or Attribution-ShareAlike. The app shows every
piece's composer, the maintainer who typeset it, its licence, and a link to its Mutopia page
wherever the piece is open, as those licences ask.

The MIDI file in `tests/fixtures/fur-elise-mutopia-931.mid` is Mutopia piece 931, Beethoven's
"Für Elise", typeset by Stelios Samelis and placed in the public domain.

