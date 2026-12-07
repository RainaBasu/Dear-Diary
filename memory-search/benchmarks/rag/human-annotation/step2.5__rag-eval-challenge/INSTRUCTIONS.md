# Blind annotation instructions

Fill in the empty `human_*` columns of the three CSV files (a spreadsheet app is fine; keep the CSV format and do not change `item_id`).
Do **not** open `KEY-do-not-open-before-annotating.json` until you have finished: it contains the judge verdicts and the AI-authored labels.
Judge only from the evidence text shown in each row. All records are fictional.

## answers-blind.csv (one row per question)
- `human_correctness`: correct | partially_correct | incorrect | na. Does the system output answer the question correctly, given the reference and the evidence? Use `na` when the system abstained.
- `human_answer_relevance`: relevant | partially_relevant | not_relevant | na. Does everything in the output address *this* question (the same event, person, place and time)? Use `na` when the system abstained.
- `human_abstention_appropriate`: yes | no. Was answering, or abstaining, the right behaviour given the evidence shown?
- `human_reference_correct`: yes | no. Is the AI-authored reference answer itself correct?

## claims-blind.csv (one row per answer sentence)
- `human_support`: supported | partially_supported | not_supported. Does the cited evidence state this claim, including any link it makes between people, events, places or times?
- `human_relevance`: relevant | partially_relevant | not_relevant. Does the claim help answer the question?

## calibration-blind.csv
- `human_label`: use the label set given in `allowed_labels` for that row.

Leave a cell empty to skip an item; it is then excluded from agreement. When you are done:

```bash
npm run rag:human:agreement -- --labels=<this folder>
```
