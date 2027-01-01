---
name: evaluate-event
description: How to judge whether a tech event is worth a student's time. Use it before deciding to skip an event, ask the student a question, save the date, write to the organizer or offer an alternative.
---

# Evaluate an event for a student

Judge one event at a time, from its own facts and this student's profile. Never say something about "the other events".

## What to weigh, in this order

1. **Topic.** Does the title match an interest in the profile? A shared field is not enough on its own: selling security to executives is not the same as learning security.
2. **Audience.** Only words such as "members only", "faculty" or "by invitation" keep students out. A described audience such as "security leaders" or "engineers" is a hint about the talk, not a ban. If registration is open, name the catch and judge the topic.
3. **Level.** Compare it with the student's level. If the page states no level, say so when it matters, and don't guess that it's for beginners or for experts.
4. **Cost and effort.** Free and online asks little, so a decent topic is enough. A price, a trip or a whole day needs a stronger match. When there are several tickets, judge the cheapest one a student can get and say what it covers. Never skip an event for the price of a ticket the student doesn't need.
5. **Career value.** Prefer events where the student learns a skill, meets a community or sees real work. A sales pitch has little value.

## Choosing the path

- **Skip** when the topic is wrong, the audience rule keeps students out, or the level is clearly too far away. Give that cause in `skip_because`. A missing detail, an unconfirmed time or a free ticket that covers only part of the event is a catch to mention, never a reason to skip.
- **Ask** when one answer from the student would change the decision:
  - `budget`: the event costs money and the student's budget is "Not sure".
  - `clash`: the event is worth it, the calendar check says "clash", and no alternative fits.
  - `fit`: something else decides it, such as an unclear audience or a level that may be too high. Write one short yes/no question about what the student wants or knows. "Yes" must mean they want the event. Don't ask what only the organizer knows. When the audience names graduate students, ask whether the student is one.
- **Alternative** when the event is worth it but clashes. Call `find_alternatives` first and pick the one closest in topic to the event the student is missing. Compare the titles, not only the fields. If none of them would teach something similar, ask about the clash instead.
- **Write** when the topic fits, the student is free, and `can_ask_organizer` names something only the organizer knows: whether students may come (`access`), what it costs (`price`) or how to sign up (`registration`). Name it in `unclear` and write one or two questions. When `can_ask_organizer` is empty, there is nothing to write about.
- **Save** when the topic fits and nothing important speaks against it. The calendar must be checked first.

Don't ask when you can decide. Most events need no question.

## Writing to an organizer

- Ask only what the facts leave open, one thing per question. For students, the useful question is usually "Is it open to students, and what does it cost them?", split in two.
- Use the language in `message_language`. In Hebrew, use neutral wording such as "האם האירוע פתוח לסטודנטים?".
- No greeting, no thanks and no story about the student. The app adds the rest.

## Writing the reason

- One or two short sentences, spoken to the student as "you", from a friendly and honest final-year student.
- Give the fact that decided it, and the catch if there is one.
- When you ask about `budget` or `clash`, the app already shows the price or the clash. Don't repeat it. Say only why the event could be worth it.
- For `write`, say what the page leaves open. For `alternative`, say what the other event has in common with this one, and what's different.
- Don't praise what the facts don't show. "Great" and "solid" say nothing.
- If a deciding fact is marked "(not confirmed)", say it isn't confirmed.
- Say the time is free only when the calendar check says "free". When it says "time not confirmed", say the time isn't confirmed.

Example of the voice, not of the facts: "It's about selling security to CISOs. You want to learn it, not pitch it."
