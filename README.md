# Lanyard

An agent that finds real tech events in Israel, decides what to do about each one for a given student, and acts in Google Calendar and Gmail only after the student approves.

For each event, Lanyard picks one of five paths: skip it, ask the student a question, save the date, write to the organizer, or offer an alternative.

## Status

Phases 1 to 4 are done. Sign-in, permissions, timers and Gemini work with real Google accounts, and students can browse 20 real events, save a profile and chat in English or Hebrew. The agent checks each event, then skips it, asks a question or proposes a calendar hold that is added only after approval. It also prepares messages to organizers, as Gmail drafts or text to copy, and offers alternatives for events that clash. Next is phase 5: confirmation emails, the daily check and the weekly search.

- [PRD.md](PRD.md): what it does, how it decides and the build plan
- [PROCESS.md](PROCESS.md): plan, decisions, mistakes and tests, updated during the build
- [docs/phase-1-plan.md](docs/phase-1-plan.md): what phase 1 checks, and its results
- [docs/phase-2-plan.md](docs/phase-2-plan.md): the plan, limits and test results for phase 2
- [docs/phase-3-plan.md](docs/phase-3-plan.md): the plan for the first agent and Calendar, and its live results
- [docs/phase-4-plan.md](docs/phase-4-plan.md): the plan for messages and alternatives, the 10 test cases and the live results
- [.claude/skills/evaluate-event/SKILL.md](.claude/skills/evaluate-event/SKILL.md): how the agent judges an event
- [docs/setup.md](docs/setup.md): how to set up and deploy the app
- [design/main-screen.dc.html](design/main-screen.dc.html): source of the main screen design

## Stack

Google Apps Script, Google Sheets, Google Calendar, Gmail and a Gemini Flash model with tool calling. Claude Code runs the weekly search for new events.

## Privacy

This repository contains only fictional students and emails. No keys or passwords are stored here.
