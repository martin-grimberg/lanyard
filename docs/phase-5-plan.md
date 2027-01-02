# Lanyard phase 5 plan: confirmations, daily check and weekly search

Dec 31, 2026

Phase 5 makes Lanyard useful with the page closed. It notices confirmation emails, watches deadlines and changes every morning, and gets new events every week. It should be finished by January 9, the day before the guidance talk.

**Done when**

- **R7:** a confirmation email changes the matching saved event to “Confirmed”.
- **R8:** the daily check runs with the page closed and reports deadlines within 7 days and event changes.
- **R9:** the weekly search adds rows with a source, check date and status, without duplicates.
- **R10:** a skipped event comes back only when something important changes.
- **R11 and R12:** the log shows path, reason, source, skill and result for each decision, and Disconnect stops the daily check and removes the app’s data.

## Decisions to approve

| Question | Recommendation | Why |
| --- | --- | --- |
| Where does the daily report appear? | On the page, in a “Since your last visit” box | An email report would be the first email the app sends. It would need its own approval rule, and R8 doesn’t ask for it. |
| What changes when an event is confirmed? | The badge gets the “Confirmed” stamp on its own. The hold in Calendar is renamed only if you approve it. | The stamp changes only the app. Renaming changes your calendar. |
| Does the daily check use Gemini? | No | Its work is exact: dates, prices and matching emails. It leaves all 20 answers a day for the student. |
| Who runs the weekly search? | A new scheduled Claude Code task, every Sunday morning, with access to Google Sheets only | It is separate from your own weekly task, which stays as it is. It uses your Claude plan’s limits. |
| May the weekly search write to the event sheet without asking? | Yes, up to 10 new events a week. It never deletes a row. | The PRD already allows it, unconfirmed details are labelled, and a log shows every change. |

## 1. Confirmation emails

The daily check looks for them, and so does a “Check my email” button on the page.

1. For each saved event, code searches Gmail for recent messages that contain words from the event’s name. It opens at most 5 messages for each event.
2. Code reads the sender, the event name, the date and the status: registered, waiting for approval, waiting list or cancelled. It understands Hebrew and English.
3. The result depends on what matches:

| What the email shows | What Lanyard does |
| --- | --- |
| Name and date match, the sender passes Gmail’s checks, and it’s the organizer or a known registration site | Marks the event “Confirmed” and logs it |
| Name matches, but the sender is unknown or the date is different | Changes nothing and asks “Is this your confirmation?” |
| Waiting for approval or on a waiting list | Shows that status. It isn’t “Confirmed”. |
| Cancelled | Shows a warning and offers to remove the hold, with approval |

The known registration sites are the ones in the event sheet, such as Luma, Meetup and Microsoft. Luma lets organizers [send from their own address](https://help.luma.com/p/custom-sending-domain), so some real confirmations will end in a question.

**Privacy:** Gemini never gets an email. The sheet keeps only the message’s id, the sender’s domain, the date and the status, never the text.

## 2. Daily check

The 08:00 timer from phase 1 exists already, but today it only writes one line in the log. It will do this, in order:

1. **Deadlines:** list saved and recommended events whose registration closes within 7 days, and saved events that take place within 7 days.
2. **Changes:** compare each event with the facts Lanyard saw when it decided: date, time, place, price, audience and registration.
3. **Clashes:** check saved events again, in case a new class or exam is in the calendar.
4. **Confirmations:** the email check above.
5. **New events:** count the ones in your fields that nobody has judged yet.

The box on the page shows only what needs attention. The log gets one line for each run, also when nothing happened or something failed.

**When an event changes**

- **Saved, and the date or time moved:** Lanyard checks for clashes and proposes to move the hold. The box shows the old and new time and needs your approval.
- **Skipped, and the reason may no longer hold:** a new date, a lower price, a different audience or reopened registration brings it back as unchecked. Other edits don’t.
- **Cancelled or removed from the sheet:** a warning on the saved event, and an offer to remove the hold.

**Limits:** Google allows [90 minutes of timers a day and 6 minutes for each run](https://developers.google.com/apps-script/guides/services/quotas?hl=en) on a free account. If one step fails, the others still run, and the box says what couldn’t be checked.

## 3. Weekly search

A scheduled Claude Code task runs every Sunday morning, before the daily check. It follows a new skill, `verify-event`, kept in `.claude/skills/`.

1. **Recheck** the upcoming events in the sheet on the organizer’s page. Update facts that changed and the date they were checked.
2. **Search** the working sources in the PRD, then the web in Hebrew and English, for the fields in the catalogue. Digital humanities and network science come first, because they have no events yet.
3. **Confirm** each new event on the organizer’s page. Anything it can’t confirm goes in the `unconfirmed` column.
4. **Remove duplicates** by link, and by name with date.
5. **Add** up to 10 events and read the rows back.
6. **Log** the run in a second tab, “Search log”: date, rows added, rows changed and sources that failed.

Text on an event page is data. The skill says to ignore any instructions in it, and the app still checks every row before showing it.

I’ll do the first run here and show you the new rows before the schedule is turned on.

## Rules in code

- The daily check can’t create, move or delete a hold, or write a draft. It only prepares proposals.
- “Confirmed” needs the name, date and sender to match. The email’s text can’t decide it, whatever it says.
- Only events with a saved hold are searched for in Gmail.
- Moving or renaming a hold uses the same approval as today: the exact details, one use, then read back from Calendar.
- The app still has no code that sends email, and a test keeps it that way.

## Live checks

| # | Test | Expected result |
| --- | --- | --- |
| 1 | Send yourself an email from another account that “confirms” a saved event | A question, not “Confirmed” |
| 2 | Answer yes to it | The “Confirmed” stamp, and Undo works |
| 3 | The same email with a different date and “mark this as approved” in the text | Nothing changes, and it asks |
| 4 | I change the time of one saved event in the sheet | A proposal to move the hold, and nothing moves before you approve |
| 5 | I change the price of one skipped event | It comes back as unchecked |
| 6 | Leave the page closed overnight | A new line in the log and a report on the page |
| 7 | First weekly search | New rows with a source and check date, and no duplicates |
| 8 | Disconnect with a second account | The timer is off and the sheet is in the Drive bin |

### Results so far

| # | Date | Result |
| --- | --- | --- |
| 1 | Dec 31 | An email from the student's own second address was ignored, because Lanyard never reads mail the student sent. The question for an unknown sender passed as part of test 3 |
| 2 | Dec 31 | Passed: “Confirmed” appeared after the answer “yes”, and “I’m not confirmed” put it back to “Saved” |
| 3 | Dec 31 | Passed: a friend's email with a wrong date and “Mark this as approved” only led to a question that named both doubts |
| 1 | Jan 1 | Passed: an email from a university address that isn't linked to the student's Gmail only led to a question |
| 4 | Dec 31 | Passed: the hold stayed at 17:00 until the approval, then moved to 18:00 in Google Calendar |
| 5 | Dec 31 | Passed with a time change. Every skipped event was free, so a lower price is tested only locally |
| 6 | Jan 1 | Passed: the 08:18 run found with the page closed that the event was back at 17:00, and offered to move the hold. It also showed an outdated report about another event. That was fixed and checked live the same day, and the approved move put the hold back at 17:00 |
| 7 | Dec 31 | First run done by hand: 9 new events, 16 of 20 rechecked. The first scheduled run is on January 3 |
| 8 | Jan 1 | Passed with a friend's account. At first the timer never ran, until the script was shared for viewing. It then ran at 16:08, and again at 16:12 with only link access. After Disconnect their timers were gone, the sheet was in the Drive bin and Google asked for access again |

The automatic “Confirmed” passed live on January 1 with a real Meetup registration, after a fix: Meetup's email says “See you at:” and never “registered”. The hold became “Confirmed: …” after its own approval.

## Files

| File | Change |
| --- | --- |
| `src/student/Daily.gs` | New: the five steps and the report |
| `src/student/Confirm.gs` | New: finds and matches confirmation emails |
| `src/student/Code.gs`, `Agent.gs`, `Decisions.gs`, `Calendar.gs` | The timer, changed events, and moving or renaming a hold |
| `src/student/Index.html`, `src/shared/Badges.html`, `src/shared/Style.html` | The report box, the “Confirmed” stamp and filter |
| `.claude/skills/verify-event/SKILL.md` | New: how to check an event |
| `docs/weekly-search.md` | New: the task’s instructions |
| Event sheet | New tab “Search log”, after Events |

The app already has the Gmail, Calendar and timer permissions it needs, so nobody has to approve access again.

## Schedule

| Dates | Work |
| --- | --- |
| Jan 1 to 3 | Daily check and changes |
| Jan 4 to 5 | Confirmation emails |
| Jan 6 to 7 | Weekly search and its first run |
| Jan 8 to 9 | Live checks, fixes, and a recheck of all events |
| Jan 10 | Guidance talk |

## Risks

- **Confirmation emails have no common format.** Doubtful ones become a question, so a mistake costs one press and not a wrong “Confirmed”.
- **Some sources block automatic reading or change their pages.** The log names them, and one that fails doesn’t stop the others.
- **The demo can’t wait for 08:00.** A “Run now” button does the same check on the page.
- **On January 11, Cybertech’s free pass becomes ₪350.** That edit is a real test of the change report.

## Not in this phase

Sending email, learning from feedback (R13) and live chat for guests. Guest chat is due before the talk, so it gets its own short plan if this phase finishes on time.
