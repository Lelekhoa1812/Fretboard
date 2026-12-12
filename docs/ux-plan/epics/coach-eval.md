# Epic: The coach is judged live on every instrument
Covers: CAP-06
Initiative: I-1

## Story S-eval-1: A live eval asks real learner questions on each non-guitar instrument
Status: built
Verify: with the app running, run `EVAL_URL=http://localhost:3123 npm run eval:live`: it asks 42 questions on bass, ukulele (including baritone), violin, viola, cello and piano, judges each answer with the app's own engines plus hand-checked facts, and writes every transcript to reports/coach-eval/ for a person to check against the tool results. `EVAL_REJUDGE=1` re-judges saved transcripts without asking again; `EVAL_RUNS=2` asks each question twice (saved as `<id>.r2.json`), `EVAL_DIR` names the report folder and `EVAL_ONLY` takes a comma list of case ids. A model outage or a cut-off answer is asked once more, and the judge also flags LaTeX in the text, raw chips in the text, an answer cut off by the provider and two keys mixed in one answer.
Depends on: none

## Story S-eval-2: An answer always has words, even when follow-up chips came first
Status: built
Verify: ask on ukulele "What is a good strumming pattern for a beginner ukulele player?": the answer is written text with the rhythm card, not chips alone; the coach's loop gives a chips-only step one more round to write it (eval case uke-strum).
Depends on: none
