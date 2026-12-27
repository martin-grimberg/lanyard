# Lanyard

An agent that finds real tech events in Israel, decides what to do about each one for a given student, and acts in Google Calendar and Gmail only after the student approves.

For each event, Lanyard picks one of five paths: skip it, ask the student a question, save the date, write to the organizer, or offer an alternative.

## Status

Planning and design are done. The app is not built yet.

- [PRD.md](PRD.md): what it does, how it decides and the build plan
- [PROCESS.md](PROCESS.md): plan, decisions, mistakes and tests, updated during the build
- [design/main-screen.dc.html](design/main-screen.dc.html): source of the main screen design

## Stack

Google Apps Script, Google Sheets, Google Calendar, Gmail and a Gemini Flash model with tool calling. Claude Code runs the weekly search for new events.

## Privacy

This repository contains only fictional students and emails. No keys or passwords are stored here.
