# How to write a changelog line

Read by both jobs in `.github/workflows/changelog.yml`, so a line for a
frontend pull request and a line for a backend pull request read the same.

Calibrate is a web app where nonprofit teams test and evaluate voice AI
agents. A line is ONE sentence saying what a person using the app can now do,
or what stopped going wrong.

## When to write SKIP instead

Some pull requests change nothing a person using Calibrate can see: a fix to a
test, a change to how the code is built, checked or deployed, a change to a
workflow file, a script only developers run, notes for developers, or a change
to CHANGELOG.MD itself. For one of those, write SKIP instead of a sentence, and
the changelog gets no line for it. Only do this when you are sure: when in
doubt, write the sentence.

## Rules for the sentence

- Say what changed for the person using the app, not what the code does.
- Plain everyday words. No technical vocabulary at all: no hook, endpoint,
  component, state, cache, poll, payload, refactor, API, backend, frontend,
  render, route, query, parameter, pagination.
- No machine learning or statistics words: no inference, ground truth,
  precision, recall, aggregation, distribution, threshold.
- Use the app's own words: agent, test, test run, evaluator, annotator,
  labelling task, item, score, benchmark, trace, workspace, persona, scenario,
  simulation.
- One sentence, sentence case, no full stop at the end, no em-dashes, expanded
  contractions (does not, cannot), no marketing words.
- Do not invent anything the pull request does not show.
- No heading, no dash, no pull request number, no quotes.
