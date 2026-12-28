# Phase 1 plan: accounts and connection checks

Goal: find out whether the riskiest parts of the PRD work before building on them. No product features yet.

## Questions to answer

| Question | How it is checked | Passes when |
| --- | --- | --- |
| Can a second Google account sign in? | Someone else opens the student app link | The page shows their email and their own empty log |
| Does the app use each student's own data? | Both accounts run the Private sheet check | Each one finds a different sheet in their own Drive |
| Does a timer run with the page closed? | Daily check adds a test run after about a minute | "test check" appears in the log of both accounts |
| Does the real daily timer run? | Leave it on overnight | "daily check" appears the next morning, around 08:00 |
| Does Gemini choose a path through a tool call? | Gemini check | It returns one of the five paths |
| What is the free Gemini limit? | Read it at aistudio.google.com/rate-limit | The number is written below |
| Does the guest demo open without sign-in? | Open its link in a private window | The server check passes |

## Design choices

- **Two Apps Script projects.** The guest demo runs as its owner. If it shared a project with the student app, it would also share the owner's Calendar and Gmail permissions.
- **Narrow permissions.** `drive.file` reaches only files the app created. Free or busy times come without event titles.
- **No calendar or email changes in this phase.** The checks only read.
- **Five Gemini checks a day per student**, because the free limit is shared by everyone.

## Main risk

Gmail access is a permission Google restricts. Users will see an "unverified app" warning, and since mid-2026 some developers have reported a harder "This app is blocked" screen on new projects ([July](https://groups.google.com/g/google-apps-script-community/c/noQh-res_YI), [October](https://discuss.google.dev/t/default-apps-script-authorization-blocked-while-an-existing-script-under-the-same-owner-continues-to-run/406956)). Neither report has a confirmed fix.

If that happens:

1. Link the script to a standard Google Cloud project and set its consent screen to production, unverified.
2. If Gmail is what triggers it, remove the Gmail permissions. Students would open a prefilled email themselves, and paste a confirmation into the chat.

## Results

| Check | Owner account | Second account |
| --- | --- | --- |
| Sign-in | Passed, Dec 27 | Works, reported by the owner, Dec 27 |
| Calendar | Passed, Dec 27 | Works, reported by the owner, Dec 27 |
| Gmail | Passed, Dec 27 | Works, reported by the owner, Dec 27 |
| Private sheet | Passed, Dec 27 | Works, reported by the owner, Dec 27 |
| Test timer | Passed, Dec 27 | Works, reported by the owner, Dec 27 |
| Daily timer | Passed, Dec 28 at 08:17, with the page closed | Not checked |
| Gemini | Passed, Dec 27, with the backup model after 2 overloaded tries | Works, reported by the owner, Dec 27 |
| Guest demo | Passed, Dec 27, in a private window without sign-in | Not needed |

Gemini free limits, read in AI Studio on Dec 27. They apply to the whole Google Cloud project, so every student shares them:

| Model | Requests a minute | Tokens a minute | Requests a day |
| --- | --- | --- | --- |
| Gemini 3.5 Flash-Lite (main) | 15 | 250,000 | 500 |
| Gemini 3.8 Flash (backup) | 5 | 250,000 | 20 |

## Found while testing

- The Calendar check reads only the main calendar. Students often keep classes in a separate one, so the clash check in phase 3 must let them choose which calendars count. This needs one more permission, `calendar.calendarlist.readonly`.
- Gemini answered 503 (overloaded) on the first try with `gemini-3.8-flash`. The app now retries twice, the second time with `gemini-3.5-flash-lite`, and failed tries don't use up a student's daily checks.
- With the retries, `gemini-3.5-flash-lite` chose "ask" as expected, but the whole check took 19.7 seconds because `gemini-3.8-flash` was tried twice first. The lighter model is now the first choice and the other one is the backup. The 10 test cases in phase 4 will show whether its decisions are good enough.
- The PRD limits (30 messages a day, up to 6 steps each) would let one student use 180 of the 500 shared daily requests. Phase 2 needs a daily cap on Gemini requests per student, several events judged in one request, and a clear message when the shared limit runs out.
