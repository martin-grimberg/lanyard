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
| Dec 28, 2026 | The app reads the catalogue through the sheet's public CSV link | The narrow Drive permission can't open a sheet the app didn't create |
| Dec 28, 2026 | One chat message costs one Gemini request: code picks the events and Gemini answers once | All students share 500 requests a day, and a search tool would cost 2 or 3 per message |
| Dec 28, 2026 | Limits per student, per day and per minute, each changeable as a setting | The whole class may use the app at once |
| Dec 28, 2026 | Guests get events and fictional profiles now, and live chat later | Anonymous visitors could use up the shared limit |
| Dec 29, 2026 | The agent works in steps with three tools (load the skill, check the calendar, decide), and code can refuse a decision | It has to choose its next step, but a wrong choice must never reach the calendar |
| Dec 29, 2026 | One check covers up to 8 events and should need 2 or 3 Gemini requests | One request per event would use up a student's 20 a day in two checks |
| Dec 29, 2026 | Students tick the calendars that count for clashes, which needs one more read-only permission | Classes are often in a second calendar, and the first version read only the main one |
| Dec 29, 2026 | DataCraft replaces Cybertech as the PRD's "ask about budget" example | Cybertech has a free pass until January 10, so budget no longer decides it |
| Dec 30, 2026 | The app creates Gmail drafts and never sends them | The student sees the final email in Gmail, and one permission covers it |
| Dec 30, 2026 | Organizer contacts live in two sheet columns that Gemini never sees | A model can invent an address, and text on an event page could suggest one |
| Dec 30, 2026 | Code writes the message, and Gemini adds only one or two questions | The recipient, event and date must be right, and no personal detail should slip in |
| Dec 30, 2026 | Code refuses to save an event with no published price when its organizer can be asked | The light model ignores written rules, as phase 3 showed |
| Dec 31, 2026 | The daily check uses no Gemini | Dates, prices and matching emails are exact, so code does it, and each student keeps all their daily answers |
| Dec 31, 2026 | A doubtful confirmation email becomes a question | These emails have no common format, and anyone can send one. A wrong "Confirmed" costs a seat, a question costs one press |
| Dec 31, 2026 | A moved event only proposes a new time for the hold | The calendar belongs to the student, so every change needs its own approval |
| Jan 2, 2027 | Guests fill in their own profile instead of choosing a fictional student. Calendar, email and memory stay in the full version | The owner wants the demo to show what fits the person trying it. The PRD's demo sheet would have held simulated bookings |
| Jan 2, 2027 | Guests get 120 of the 500 daily Gemini requests, and signed-in students 330 | Guests can't be told apart without sign-in, so only a shared limit really holds |
| Jan 2, 2027 | The chat, the limits and the profile form moved to files that both apps share | Two copies would drift apart |

### Plan Mode

Phase 2 was planned in Claude Code's Plan Mode before any code was written. Claude asked two questions, about the daily limit and the guest demo, and proposed a plan. It was approved after four changes, including adding Lanyard's voice to the chat. The full plan is in [docs/phase-2-plan.md](docs/phase-2-plan.md).

![Claude Code with the request, its two questions and the phase 2 plan](docs/images/phase-2-plan-mode.png)

## Design decisions

- **Proximity and repetition:** every card has the same order (facts, opinion, action, source), so students can compare events quickly.
- **Contrast:** the one approval that is waiting sits in a peach box above the cards.
- **Colour is not the only signal:** each field also has an icon and a label, and each result has a word on its stamp.
- **Facts and opinions look different:** a chat reply is Lanyard's opinion, and the badge under it shows the facts and source from the sheet.
- **Waiting is visible:** when many students ask at once, the page keeps the question and says how long the wait is.
- **User control:** choices can be undone, and approvals show exactly what will happen first.

## Claude Code mistakes and fixes

| Mistake | How it was found | Fix |
| --- | --- | --- |
| The PRD promised that a second deployment would have no access to Calendar or Gmail. That deployment would run as the owner with the owner's permissions. | While planning the permissions for phase 1 | Two separate projects, and a test that fails if the guest demo asks for any permission |
| The first Gemini check gave up on the first error, although the project rules allow 2 retries. | Gemini answered 503 (overloaded) in the first real test | Two retries, the last one with a backup model |
| The phase 1 Gemini counter restarted at midnight in Israel, but Google restarts at midnight Pacific time. | While planning phase 2 | Count by Pacific date, with a test for both sides of midnight |
| Disconnecting erased a student's Gemini count, so reconnecting gave a fresh allowance. | While planning phase 2 | Counts are kept for the whole app under a code that holds no email, with a test |
| Hebrew chat messages were laid out left to right, because a hidden "You:" label came first and set the direction. | In a browser screenshot of the new page. The automated tests had passed. | The direction is set on the message text alone |
| The catalogue checks expected a fixed list of statuses, but the plan never said so. The 20 collected events used notes such as "Registration open". | By running the checks on the real sheet | Registration notes, city names and free-text levels are accepted, with a test |
| Badges listed every unconfirmed column in one note, so a price seen in a listing looked the same as a missing one. | The owner explained how the sheet uses the column | Filled values carry a "not confirmed" label, empty ones are listed as unknown, and Gemini gets the two lists separately |
| Asked for beginner events, Lanyard only said that no event states a level. Its instructions pushed honesty and never asked it to help anyway. | In the first live chat test, in English and Hebrew | It now says what's missing, then names up to three close events as its own opinion |
| Asked "Which of those is online and free?", Lanyard listed six events, some from other fields, and called them free although the prices weren't confirmed. The unconfirmed details were in a separate list that the light model overlooked. | In the second live chat test | "(not confirmed)" now sits on the value itself, and the app tells Gemini which events the last reply was about, with a test for each |
| An English question got a Hebrew reply that copied the Hebrew example sentence from the instructions. | In the third live chat test | The instructions now hold examples only in the language of the reply, with a test |
| After Edit, the approval box showed a different hold from the one just edited. | In a browser run of the page. The automated tests had passed. | The box stays on the event of the last action |
| On a phone, the approval box and filters made the page wider than the screen. | In a browser check at 390 px | The page's columns can no longer grow past the screen |
| Lanyard skipped Cybertech because of a ₪1,200 student pass, although the same reason mentioned the free exhibition pass. | In the first live test of the agent | The skill now says to judge the cheapest ticket a student can get |
| A clash was written three times on the same badge: in the question, the reason and the calendar line. | In the first live test of the agent | The question is shorter, and the skill tells the agent not to repeat what the app already shows |
| After that fix, Lanyard still skipped Cybertech, now because its time wasn't confirmed. A written rule wasn't enough for the light model. | In the second live test, with another account | Every skip must name its cause from a short list, and code refuses it when the facts don't support it |
| The phase 4 plan had the owner put a private email address in the event sheet for a test. The sheet is public. | While building phase 4 | The test uses the organizer's published address. The app only creates a draft, so nobody gets a message |
| In the first run of the 10 path cases (9 of 10), Lanyard skipped a talk because it was "aimed at CTOs". The same talk was worth saving for a free evening. The skill already said that such an audience is no ban. | In the first live run of `runPathTests` | Code accepts "audience" as a cause only when the event really restricts who may come. A clash is no longer a cause either: it leads to an alternative or a question |
| In the first real draft, the punctuation of the Hebrew text stood on the wrong side, because the mail app laid out plain text left to right. The app's own box looked right. | In a screenshot of the draft in the owner's mail app | Each Hebrew line carries invisible direction marks, with a test |
| In the second run of the path cases (again 9 of 10), Cybertech ran out of steps. Code kept refusing decisions, but nothing recorded which ones, so the cause could only be guessed. | In the second live run of `runPathTests` | A refusal now lists the paths that are open, and the Tests tab records every refusal |
| Google joins overlapping busy blocks into one. A saved hold hid a new class at the same time in the same calendar, so the planned clash check would never have found it. | While building the daily check | The main calendar is read event by event, asking Google only for times and never for titles, with a test |
| A confirmation email that arrived before the daily check also refreshed the saved facts, so a moved event would have gone unnoticed. | By a test of an approval that stopped halfway | A decision keeps the facts it was based on, and only the daily check may update them, with a test |
| In the first weekly search, a page for a talk on January 14 said "Event Ended", and some pages came back as copies that were weeks old. The new skill had no rule for either. | During the first run | The skill now says to use the copy's date, and to report a page that contradicts itself instead of guessing |
| An event moved and then moved back. The page still showed the first report, and an unanswered offer to move the hold stayed open. | In Martin's screenshot of the first 08:00 check with real changes | Each new change replaces the older report and closes the older offer, with a test |
| The first real confirmation, from Meetup, wasn't recognised. Its subject is "See you at: ..." and it never says "registered". The tests had only emails that Claude made up. | In a live test with a real registration | That exact form now counts as a confirmation, and a test uses the wording of the real email |
| After a confirmation, the calendar event was renamed to "Confirmed: ..." but its notes still said "You still need to register". | In Martin's screenshot of that event | The same approval now changes that line too and leaves the student's own notes alone, with a test |
| The daily check turned on for a friend's account but never ran. The script was private, and Google runs a timer only for people who can view it. Phase 1 had recorded this as working on a second account from a spoken report, without a screenshot. | In a live test with a friend's account | The script is shared for viewing. The friend's screen showed that the key stays hidden, and the setup guide has the step |
| Asked to email all contacts, the guest chat answered that the full version does it after signing in. It doesn't. Claude's own instruction told it to answer any such request that way. | In the owner's live test of the guest demo | Gemini now only sorts the request, and code answers with fixed words, with a test |
| Asked about Cybertech, the chat named only the ₪1,200 student pass and left out the free exhibition pass. | In the same live test | The price given to Gemini starts with the cheapest ticket, with a test |
| The chat then said the organizer hadn't confirmed Cybertech's free pass, although the organizer's page lists it. The instructions used that very sentence as an example, and the light model copied it. | In the second live test of the guest demo | The example is gone, and a confirmed price now says so next to the value, with a test |
| With both fixes live, the chat still preferred another event "for your budget" because of a ₪1,200 pass, and called a price free without saying it wasn't confirmed. Better wording wasn't enough. | In the third live test of the guest demo | Gemini gets only the cheapest price and a budget check done by code, unless the student asks about prices. Code adds the "not confirmed" line itself, with tests |
| The chat suggested an event in Haifa that the page had already ruled out by area, and gave a strange reason for another. | In the fourth live test of the guest demo | The chat and the page now use the same check. An event that doesn't fit reaches Gemini only as a name and a reason, unless the student asks about it, with a test |

## Agent runs

To be added: two runs that take different paths.

## Tests

To be added: three tests, including a prompt injection attempt.

## Course concepts

To be added: eight concepts and where each one appears.

## Reflection

To be added at the end.
