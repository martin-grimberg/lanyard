# Lanyard

An agent that finds real tech events in Israel, decides what to do about each one for a given student, and acts in Google Calendar and Gmail only after the student approves.

For each event, Lanyard picks one of five paths: skip it, ask the student a question, save the date, write to the organizer, or offer an alternative.

## Status

Phase 1 is done: sign-in, permissions, timers and Gemini work with real Google accounts. Phase 2 is in progress: the event catalogue, profile and chat are built and pass the automated tests. The 20 collected events pass the catalogue checks. The live tests are still to come.

- [PRD.md](PRD.md): what it does, how it decides and the build plan
- [PROCESS.md](PROCESS.md): plan, decisions, mistakes and tests, updated during the build
- [docs/phase-1-plan.md](docs/phase-1-plan.md): what phase 1 checks, and its results
- [docs/phase-2-plan.md](docs/phase-2-plan.md): the plan, limits and test results for phase 2
- [docs/setup.md](docs/setup.md): how to set up and deploy the app
- [design/main-screen.dc.html](design/main-screen.dc.html): source of the main screen design

## Stack

Google Apps Script, Google Sheets, Google Calendar, Gmail and a Gemini Flash model with tool calling. Claude Code runs the weekly search for new events.

## Privacy

This repository contains only fictional students and emails. No keys or passwords are stored here.
