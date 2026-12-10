---
name: feature
description: Build a Linkpost feature end to end (API, dashboard and public pages) with tests, optimisation and full verification. Use when the user types /feature <description>.
---

Delegate to the `feature-builder` agent with the user's description as the task, then run the `quality-reviewer` agent on the result. If the reviewer returns FIX FIRST, send the findings back to `feature-builder` and re-review (max 3 rounds). Finish with a short report: what changed, exact `npm run check:all` outcome, and follow-ups. Do not commit, push or merge unless asked.
