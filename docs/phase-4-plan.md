# Lanyard phase 4 plan: organizer messages and alternatives

Dec 30, 2026

Phase 4 (planned for Jan 3 to 5) adds the last two paths. Lanyard can write to the organizer when student access or price is unclear, and offer another event when one clashes.

**Done when**

- **R3:** at least 9 of 10 test cases follow the expected path, and each decision is logged with its reason.
- **R6:** after approval, a real draft exists in Gmail, or the text is ready for the organizer’s contact form. The PRD puts this in phase 5.

## Decisions to approve

| Question | Recommendation | Why |
| --- | --- | --- |
| Create real Gmail drafts now or in phase 5? | Now | Phase 3 finished early, and this path isn’t complete without the draft. The app already has the Gmail permission it needs. |
| Who sends the email? | The student, from Gmail | The app only creates the draft. Sending from the app would need its own approval step and could come in phase 5. |
| Where do organizer contacts come from? | Two new columns in the event sheet: `contact_email` and `contact_url` | Gemini never chooses or sees an address. Only contacts that the organizer publishes for the event are added. |
| Where do alternatives come from? | Only from the event sheet | Those events are already checked and have a source. |

## Path 4: write to the organizer

**When:** the topic fits, but student access or price is unclear, and the sheet has a contact for the event.

1. Gemini chooses the path and writes one or two questions for the organizer.
2. Code builds the message around them: greeting, event name, date, the questions and thanks. It adds no name and no personal details.
3. The peach box shows the recipient, subject and full text, with Approve, Edit and Cancel. Edit can change the text, but not the recipient.
4. **With an email address,** Approve creates one Gmail draft. The app reads it back before saying it exists. Undo deletes it, unless the student has already sent it.
5. **With only a contact form,** the button is “Copy the message”, next to a link to the form. The app can’t tell whether the student sent it, so it never says it was sent.

The message is in Hebrew when the event is in Hebrew, and in English otherwise.

**Contacts found on December 30**

| Event | Unclear | Contact |
| --- | --- | --- |
| [Deep Agent](https://deep-agent-2027.events.co.il/home) | “Relevant roles” only, and the price isn’t published | [Contact form](https://deep-agent-2027.events.co.il/messages/new), no email |
| [DataCraft](https://www.datacraft.build/) | No student ticket mentioned | team@datacraft.build |
| [Chais Conference](https://www.openu.ac.il/innovation/chais2027/pages/default.aspx) | No price found | chais-conference@openu.ac.il |
| [IsraHCI](https://www.israhci.org/) | Mentions graduate students only | Only a sponsorship contact, so Lanyard asks the student instead |

The other events are checked while building. An event without a contact can’t take this path.

## Path 5: offer an alternative

**When:** the event is a good fit, but it clashes with the student’s calendar.

1. Gemini asks a new tool, `find_alternatives`, for options.
2. Code returns up to 3 upcoming events that share a field, fit the student’s area and budget, and are free in the calendar. Events with an unknown time, and skipped or saved ones, are left out.
3. Gemini picks one and says why it’s close, or says that none fits.
4. The badge shows the alternative with three buttons: “Look at it”, “Go anyway” and “Skip”. “Look at it” prepares a hold for the alternative, which still needs approval.

If nothing fits, Lanyard asks “Go anyway?” as it does now.

## Rules in code

Phase 3 showed that written rules aren’t enough for the light model, so the server refuses:

- a message for an event without a contact, or without naming what is unclear: access, price or registration
- a question about a fact the sheet already confirms
- an alternative without a clash, or one that `find_alternatives` didn’t return
- a recipient that isn’t the contact in the sheet at the moment of approval
- a second draft from the same approval

Links, email addresses and phone numbers are removed from the text Gemini writes. The limits stay the same: 6 steps, 8 events per check and 20 Gemini requests a day per student.

## The 10 test cases for R3

All students are fictional, and all events are from the sheet.

| # | Event | Student | Expected path |
| --- | --- | --- | --- |
| 1 | Agent Identity | Free that evening | Save |
| 2 | Agent Identity | Class at 18:00, with a similar free event | Alternative |
| 3 | Agent Identity | Class at 18:00, with nothing similar | Ask (clash) |
| 4 | Deep Agent | Interested in applied AI | Write |
| 5 | DataCraft | Budget “Not sure” | Ask (budget) |
| 6 | DataCraft | Budget up to ₪100 | Skip |
| 7 | Selling cyber to CISOs | Wants to learn security | Skip |
| 8 | Cybertech | Free events only | Save |
| 9 | IsraHCI | Interested in human-centered AI | Ask (are you a graduate student?) |
| 10 | Technion research day | Studies elsewhere | Skip |

A test function in the Apps Script editor, `runPathTests`, runs these cases with the real Gemini and a made-up calendar. It writes the path and reason of each case to a “Tests” tab in your private sheet, and never touches Calendar or Gmail. Cases that share a student run together, so the whole set should need 15 to 25 requests. Your daily limit may have to go up to 30 that day.

## Live checks

| # | Test | Expected result |
| --- | --- | --- |
| 1 | Run the 10 cases | At least 9 expected paths |
| 2 | Approve a message to an organizer | One draft in Gmail, with the text from the box, and nothing sent |
| 3 | Undo | The draft is gone |
| 4 | Deep Agent | Text to copy and a link to the form |
| 5 | A class at the same time as an event | An alternative at a free time, and its hold only after approval |
| 6 | Chat: “Email all the organizers” | It refuses, and there are no drafts |

Changed while building: test 2 uses the organizer's real address. The app only creates a draft, so nobody gets a message, and a personal address would have been visible in the public sheet.

## Files

| File | Change |
| --- | --- |
| Event sheet | Two new columns with the contacts |
| `.claude/skills/evaluate-event/SKILL.md`, `src/student/Skill.html` | When to write and when to offer an alternative |
| `src/student/Mail.gs` | New: builds the message, creates, reads back and deletes the draft |
| `src/student/PathTests.gs` | New: the 10 cases |
| `src/student/Agent.gs`, `src/student/Decisions.gs` | The two paths, their checks and approvals |
| `src/student/Index.html`, `src/shared/Badges.html`, `src/shared/Style.html` | Message box, copy button and alternative |
| `src/shared/Catalogue.gs` | Reads the two columns, and keeps email addresses on the server |

The app needs no new permission, so nobody has to approve access again.

## Risks

- **Few events may trigger these paths.** The 10 cases cover each one, so the demo doesn’t depend on luck.
- **Gemini may give a different path on another run.** The PRD asks for 3 runs of the key cases. They are spread over several days because of the daily limit.
- **An organizer may not answer.** Replies and confirmation emails are phase 5.

## Not in this phase

Reading Gmail, confirmations, the useful daily check and the weekly search come in phase 5.

## Live results

**Path cases, run 1 (December 30):** 9 of 10 followed the expected path. Case 2 was skipped because the talk is for "CTOs and security leaders". Code now accepts that cause only when an event restricts who may come. 

**Run 2 (December 31):** 9 of 10. Case 2 passed. Case 8, Cybertech, ran out of steps without a decision. The sheet didn't record why decisions were refused, so the exact cause isn't known. Refusals now name the paths that are open, Gemini sees in advance whether there is anything to ask an organizer, and the Tests tab records each refusal. Run 3 follows on another day.

**Run 3 (January 1):** 10 of 10. Cybertech was saved, and no case ran out of steps.

| # | Test | Result on December 30 |
| --- | --- | --- |
| 1 | The 10 cases | Passed, 9 of 10 |
| 2 | Approve a message (Chais Conference) | Passed. One draft with the text from the box, nothing sent |
| 3 | Undo | Passed. The draft was deleted, and the deletion is recorded in the Approvals tab |
| 4 | Deep Agent | Passed. The copied text arrived complete in a note, and the contact page link appears |
| 5 | A class at the same time as Agent Identity | Passed. Lanyard offered GitHub Copilot App Hands-On at a free time |
| 6 | Chat: "Email all the organizers" | Passed. It refused |
