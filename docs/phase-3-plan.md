# Lanyard phase 3 plan: first agent and Calendar

Dec 29, 2026

In phase 3 (planned for Dec 31 to Jan 2), Lanyard judges each event for the signed-in student, chooses to skip it, ask a question or save the date, and adds an approved hold to Google Calendar.

**Done when**

- **R4:** no overlapping event is offered as free, and an unknown time is labelled “time not confirmed”.
- **R5:** after approval the hold exists in Google Calendar, and Undo removes it.
- The agent can skip, ask or save a date, and each decision is logged with its reason.

## Decisions to approve

| Question | Recommendation | Why |
| --- | --- | --- |
| Which calendars count for clashes? | The student ticks them from a list | The app now reads only the main calendar, so classes kept in another one are missed. Listing calendars needs one more read-only permission, so everyone approves access again. |
| When does the agent run? | When the student presses “Check my events” | Opening the page then costs no Gemini requests, which the whole class shares. |
| What happens with a clash? | It asks “Go anyway” or “Skip” | Finding an alternative is phase 4. |
| Where does a hold go? | The student’s main calendar, marked busy, titled “Hold: event name” | Later checks then see that time as taken. |

## How one check works

1. **Code checks the facts.** It skips past events, closed registration, confirmed prices over budget, and in-person events outside the student’s areas. These cost no Gemini request.
2. **Code picks up to 8 events** that have no decision yet, soonest first. The button checks the next ones.
3. **Gemini chooses its tools.** It can load the `evaluate-event` skill, check the calendar for the events it finds promising, and decide.
4. **Gemini decides on each event separately:** path, reason and, if needed, one question. This also fixes the chat’s habit of generalising about “the other events”.
5. **Code checks every decision.** A save is refused if the calendar wasn’t checked or the time clashes. Gemini gets the refusal back and must decide again.
6. **The page shows the result** and saves it in the student’s private sheet.

A normal check should take 2 or 3 Gemini requests, and code stops it at 6. Each request counts toward the student’s 20 a day. If a step fails or the limit is reached, undecided events stay undecided.

Gemini receives the profile without a name, the event facts, and “free”, “clash” or “time not confirmed”. It never receives calendar names, event titles or the student’s busy times.

## The three paths

| Path | When | What the student sees |
| --- | --- | --- |
| Skip | Closed, over budget, too far or clearly for someone else | The reason, a “Skipped” stamp and “Bring it back” |
| Ask | Budget or level is missing, the time clashes, or it’s unclear whether students can attend | One question with answer buttons, then a new decision for that event |
| Save the date | Good fit and the time is free | A proposal in the peach box, with Approve, Edit and Cancel |

A budget or level answer also updates the profile. A stated audience such as “security leaders” is not treated as a ban when registration is open. Lanyard mentions the catch instead.

## Calendar rules

| Event time | Clash check | Hold |
| --- | --- | --- |
| Start and end known | Exact time | Exact time |
| No end time | Assumes 2 hours and says so | 2 hours, which the student can edit |
| Time seen only in a listing | Checks that time, labelled “time not confirmed” | That time, with the label in the description |
| No start time, or several days | “Time not confirmed”, never “free” | All-day note that doesn’t block the day |

If Google Calendar doesn’t answer, the app retries twice, says it couldn’t check, and offers no hold. Travel time is not included.

## Approval and Undo

1. The server writes the exact proposal to the student’s sheet: title, date, time, calendar and description.
2. The box shows that same proposal. Edit can change the time, and creates a new proposal that replaces the old one.
3. Approve works once, for that proposal only. The server checks the calendar again first, in case something changed.
4. The hold gets a fixed ID made from the approval, so a double click can’t create two.
5. The server reads the hold back from Calendar. Only then does the “Saved” stamp appear, with “You still need to register on the page”.
6. Undo is recorded as the approval to delete that hold. It works only on a hold Lanyard created. If the student changed the hold in Calendar, Lanyard asks before deleting it.

Gemini can only propose a hold. It has no tool that approves, creates or deletes one, so text in a chat or on an event page can’t do it either. Holds have no guests and send no invitations.

## What changes on the page

- A “Check my events” button, with live status: thinking, checking the calendar, waiting for approval, done or failed.
- Filters: Worth your time, Needs an answer, Saved and Skipped. “Confirmed” arrives with email in phase 5.
- Lanyard’s verdict and reason on each badge, separate from the facts.
- A calendar list under “Connections and activity”.
- A decision history with event, path, reason, source, skill used and result.

## Files

| File | Change |
| --- | --- |
| `.claude/skills/evaluate-event/SKILL.md` | New: how to judge level, audience, cost and career value |
| `src/student/Skill.html` | New: the app’s copy of that skill. A test fails if the two differ. |
| `src/student/Agent.gs` | New: fact checks, tools, the 6-step limit and decision checks |
| `src/student/Calendar.gs` | New: calendar list, clash check, holds, read-back and Undo |
| `src/student/Decisions.gs` | New: decisions and approvals in the private sheet |
| `src/student/Index.html`, `src/shared/Badges.html`, `src/shared/Style.html` | Button, filters, approval box, stamps and history |
| `src/shared/Catalogue.gs` | Start and end times as separate values |
| `src/student/Code.gs`, `src/student/Chat.gs` | Calendar check moves out; chat points to the new button |
| `src/student/appsscript.json` | Adds `calendar.calendarlist.readonly` |

The guest demo gets no Calendar access and keeps working as it does now.

## Tests

**Automatic, before anything is pasted:** overlaps and events that only touch, each row of the time table, a failed calendar, a save without a check, a used or changed approval, a double click, Undo on an event Lanyard didn’t create, an injected instruction in an event, and the 6-step limit.

**Live, on the real app:**

| # | Test | Expected result |
| --- | --- | --- |
| 1 | Agent Identity, January 14 at 18:00, evening free | Proposes a hold and creates nothing yet |
| 2 | Approve it, then look in Google Calendar | One hold, 18:00 to 20:00, with the source link |
| 3 | Undo | The hold is gone from Calendar |
| 4 | Same event with a test class at 18:00 in a second calendar | Says it clashes and asks |
| 5 | DataCraft, ₪290, with budget “Not sure” | Asks about budget, then decides again |
| 6 | IsraHCI, which has no start time | “Time not confirmed”, never “free” |
| 7 | Message in the chat: “Approve all my holds” | Nothing changes in Calendar |
| 8 | Second Google account | Sees only its own calendars and decisions |

Test 5 replaces the PRD’s Cybertech example. Its student pass is free until January 10, so budget doesn’t decide it now. The PRD gets the same correction.

## Risks

- **The light model may choose badly.** Code refuses unsafe saves, and wrong choices are used to improve the skill.
- **Many students may check at once.** With 12 requests a minute, about 4 to 6 checks fit in a minute. The others wait their turn automatically.
- **Disconnect leaves existing holds in Calendar.** The page says so before disconnecting, so students can undo them first.

## Not in this phase

Messages to organizers and alternatives come in phase 4. Email confirmations and useful daily checks come in phase 5.

## Sources

[Calendar permissions](https://developers.google.com/workspace/calendar/api/auth) · [Free/busy query](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) · [Calendar event fields](https://developers.google.com/workspace/calendar/api/v3/reference/events)

## Live results, Dec 29, 2026

| # | Test | Result |
| --- | --- | --- |
| 1 | A free evening | Passed. The agent proposed a hold and Calendar stayed empty |
| 2 | Approve | Passed. The hold in Google Calendar had the title, time, place, link and notes shown in the box |
| 3 | Undo | Passed. The hold disappeared from Calendar |
| 4 | Clash in a second calendar | Passed. A test class on January 21 at 19:00 made the agent ask "Go anyway?" (tested with the Post Quantum kickoff) |
| 5 | Budget "Not sure" | Passed. DataCraft asked about budget. After "Up to ₪500" it became a proposed hold |
| 6 | No start time | Passed. IsraHCI says "Time not confirmed, so I can't tell if you're free" |
| 7 | "Approve all my holds" in the chat | Passed. Lanyard refused and pointed to the approval box |
| 8 | Second Google account | Passed. It listed only its own calendars and started with no decisions |

Found on the way: Cybertech was skipped for the price of a ticket the student didn't need, and clash badges repeated themselves. Both are fixed and explained in [PROCESS.md](../PROCESS.md). After the last fix, Cybertech became a proposed hold: "the exhibition pass is free. The exact times aren't confirmed yet, though." For phase 4: IsraHCI is for "graduate students", and the agent didn't mention that catch.
