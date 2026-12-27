# Process

Updated during the build.

## Plan and changes

| Date | Change | Why |
| --- | --- | --- |
| Dec 27, 2026 | One link with Google sign-in, plus a guest demo, instead of a copy each classmate installs | Classmates can use it immediately |
| Dec 27, 2026 | Named the app Lanyard and gave it a badge design | Every event becomes a badge, so the name, layout and stamps share one idea |
| Dec 27, 2026 | The guest demo is a separate Apps Script project, not a second deployment | Deployments of one project share the same permissions |
| Dec 27, 2026 | `gemini-3.5-flash-lite` is the main model and `gemini-3.8-flash` the backup | The first choice was overloaded and made one answer take 19.7 seconds |
| Dec 27, 2026 | The full agent is now due before the guidance talk, and tests and rehearsal follow it | The talk moved from January 3 to 10, and the presentation is on January 17 |

## Design decisions

- **Proximity and repetition:** every card has the same order (facts, opinion, action, source), so students can compare events quickly.
- **Contrast:** the one approval that is waiting sits in a peach box above the cards.
- **Colour is not the only signal:** each field also has an icon and a label, and each result has a word on its stamp.
- **User control:** choices can be undone, and approvals show exactly what will happen first.

## Claude Code mistakes and fixes

| Mistake | How it was found | Fix |
| --- | --- | --- |
| The PRD promised that a second deployment would have no access to Calendar or Gmail. That deployment would run as the owner with the owner's permissions. | While planning the permissions for phase 1 | Two separate projects, and a test that fails if the guest demo asks for any permission |
| The first Gemini check gave up on the first error, although the project rules allow 2 retries. | Gemini answered 503 (overloaded) in the first real test | Two retries, the last one with a backup model |

## Agent runs

To be added: two runs that take different paths.

## Tests

To be added: three tests, including a prompt injection attempt.

## Course concepts

To be added: eight concepts and where each one appears.

## Reflection

To be added at the end.
