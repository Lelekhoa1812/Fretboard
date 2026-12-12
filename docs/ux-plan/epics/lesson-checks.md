# Epic: Checks that match the step
Covers: CAP-08
Initiative: I-1

## Story S-check-1: Scope a step's check to its strings and frets
Status: built
Verify: a lesson step about the low E and A strings up to the fifth fret, with its check scoped to strings 6 and 5 and fret 5, asks only about those strings at frets 1 to 5 (unit test in tests/lesson-checks.test.ts; live, Teach me "Know your neck" and press Check yourself).
Depends on: none

## Story S-checks-2: An ear quiz asks about the sounds the learner confuses
Status: built
Verify: ask the coach "I can never tell a major third from a minor third by ear. Can you help me train that?": the quiz plays only major and minor 3rds, offers just those two choices, and moves on to the next question when one is picked; without a focus, an ear-interval question always offers its nearest neighbour as a choice (tests/quiz.test.ts).
Depends on: none
