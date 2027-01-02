# Set up the Apps Script projects

## Event catalogue

The catalogue is the Google Sheet "Lanyard events".

1. Keep `Events` as its **first tab**, before `Search log`, with the header row unchanged and all cells as plain text, so Sheets doesn't change the dates.
2. Keep it shared as "Anyone with the link", Viewer. Put nothing private in it.
3. For the setup below, copy its id, the long part of the address between `/d/` and `/edit`.

| Column | What to write |
| --- | --- |
| `id` | Short and unique, such as `cybertech-2027` |
| `fields` | One or more, separated by `; `, as an id or its full name: `cybersecurity`, `networks`, `data`, `web`, `applied-ai`, `human-centered-ai`, `machine-learning`, `data-science`, `knowledge-management`, `digital-humanities`, `internet-psychology`, `network-science`, `information-ethics`. The first one sets the badge colour and icon |
| `start_date`, `end_date`, `registration_deadline`, `checked_on` | `2027-01-14`. `start_date` and `checked_on` are required |
| `start_time`, `end_time` | `18:00` |
| `area` | `Tel Aviv`, `Center`, `Haifa` or `Online`. `Jerusalem` and `South` work too |
| `online` | `yes` or `no` |
| `price_ils` | A number, `0` when free, empty when unknown |
| `price_text` | Optional. Shown instead of the number |
| `level` | `beginner`, `intermediate`, `advanced` or a short note. Empty when the page doesn't say |
| `status` | A short note about registration, such as `Registration open` or `Sold out`. `Cancelled` hides the event |
| `unconfirmed` | Names of columns the organizer hasn't confirmed, separated by `; `. If the column is filled, the app shows its value with a "not confirmed" label. If it's empty, the app says it's unknown |
| `source_url` | Required, starting with `https://` |
| `contact_email`, `contact_url` | Optional. Where the organizer takes questions about this event: a published address, or else a contact page. Never a private address, because the sheet is public. Only an event with a contact can get a message |

`title`, `place`, `language`, `audience` and `source_name` are free text. After editing, run `checkCatalogue` in the Apps Script editor. It lists every hidden or doubtful row. The app shows changes within 10 minutes, or at once after `checkCatalogue`, in that project only.

## Student app

1. Create a project at [script.google.com](https://script.google.com/create) and name it Lanyard.
2. In Project Settings, turn on "Show appsscript.json manifest file in editor".
3. In the editor, replace the contents of `appsscript.json` and `Code.gs` with the files in `src/student/`. Add script files named `Profile`, `Calendar`, `Decisions`, `Mail`, `Agent`, `Daily`, `Confirm` and `PathTests`, and HTML files named `Index` and `Skill`, from the same folder. `Skill` holds plain text: delete everything the editor puts in a new HTML file first. Then add the shared files from `src/shared/`: script files named `Catalogue`, `Facts`, `Gemini` and `Chat`, and HTML files named `Style`, `Badges`, `ProfileForm` and `ChatBox`.
4. Create a Gemini key in [AI Studio](https://aistudio.google.com/apikey). In Project Settings, under Script Properties, add it as `GEMINI_API_KEY`. Never put it in a file or a chat. Add the catalogue's id as `CATALOGUE_SHEET_ID`.
5. Choose Deploy, New deployment, Web app. Execute as "User accessing the web app". Access: "Anyone with Google account". Then choose Share in the editor and set "Anyone with the link" to **Viewer**, never Editor. Google runs a timer only for people who can view the script, so without this the daily check runs for nobody but you. Viewers can read the code, which is public here anyway, but not the script properties, so the Gemini key stays hidden.
6. Open the link, fill in the profile and ask a question. Under "Connections and activity", tick the calendars that count for clashes and run each check. In "Since your last visit", press "Turn it on" for the daily check. Close the page and come back three minutes later: the box shows the time of the first run.

To use a different model, add a script property named `GEMINI_MODEL`.

### Gemini limits

Add any of these script properties to change a limit. They work at once, without a new deployment.

| Property | Student app | Guest demo | Meaning |
| --- | --- | --- | --- |
| `GEMINI_DAILY_PER_STUDENT` | 20 | 10 | Answers per student a day, or per guest visit, at most 30 |
| `GEMINI_DAILY_TOTAL` | 330 | 120 | Requests to the main model a day, everyone together |
| `GEMINI_PER_MINUTE` | 9 | 4 | Requests to the main model in 60 seconds, everyone together |

Google allows 500 requests a day and 15 a minute for both apps together, because both keys belong to the same Google Cloud project. Keep the sum below that.

The app keeps its own counts in `GEMINI_USE`. Days start at midnight Pacific time, usually 10:00 in Israel.

### What the app keeps in the student's sheet

| Tab | Content |
| --- | --- |
| Log | One line for each daily check, email check and setup step |
| Profile | The student's choices, without a name |
| Decisions | Each decision with its reason, result and the facts it was based on. The newest row of an event is its state |
| Approvals | The exact details of each hold, change or draft, and whether it was approved |
| Notices | What "Since your last visit" shows |
| Emails | For each email it opened: the message's id, date and result, and for confirmations also the sender's domain and status. Never the text |

## Weekly search

A scheduled Claude Code task follows [weekly-search.md](weekly-search.md). It runs on Sundays at 05:43 Israel time and uses this repository and the Google Sheets connector.

## Guest demo

Create a second project named Lanyard guest demo, with `Code.gs`, `Index.html` and `appsscript.json` from `src/guest/` and every file in `src/shared/`. Add two script properties: `CATALOGUE_SHEET_ID`, and `GEMINI_API_KEY` with a second key from the same Google Cloud project, so either key can be deleted without stopping the other app. Keep this project private. Run `checkCatalogue` once in the editor and approve the one permission, which lets the demo read the public sheet and ask Gemini. Deploy it as a web app that executes as "Me", with access for "Anyone".

## Updating

`src/student/Skill.html` is a copy of `.claude/skills/evaluate-event/SKILL.md`. Change both together, or `npm test` fails. When `appsscript.json` gets a new permission, everyone approves access again the next time they open the app.

A change in `src/shared/` must be pasted into both projects. After changing a file, choose Deploy, Manage deployments, Edit, New version. The link stays the same.

## Tests

### The 10 path cases

Run `runPathTests` in the student project's editor. It asks the real Gemini about 10 cases with fictional students and a made-up calendar, and writes each path and reason to a "Tests" tab in your private sheet. It doesn't touch Calendar, Gmail or your decisions. One run needs about 15 to 25 Gemini requests from your own daily answers, so set `GEMINI_DAILY_PER_STUDENT` to 30 first. A case whose event is over is written down as "not run".

### Local tests

`npm test` runs the code against stand-ins for the Google services. It needs Node 22 and no installs.
