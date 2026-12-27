# Set up the Apps Script projects

## Student app

1. Create a project at [script.google.com](https://script.google.com/create) and name it Lanyard.
2. In Project Settings, turn on "Show appsscript.json manifest file in editor".
3. In the editor, replace the contents of `appsscript.json` and `Code.gs` with the files in `src/student/`. Add an HTML file named `Index` and paste `Index.html`.
4. Create a Gemini key in [AI Studio](https://aistudio.google.com/apikey). In Project Settings, under Script Properties, add it as `GEMINI_API_KEY`. Never put it in a file or a chat.
5. Choose Deploy, New deployment, Web app. Execute as "User accessing the web app". Access: "Anyone with Google account".
6. Open the link and run each check. Close the page after "Daily check" and come back three minutes later.

To use a different model, add a script property named `GEMINI_MODEL`.

## Guest demo

Repeat steps 1 to 3 in a second project named Lanyard guest demo, with the files in `src/guest/`. Deploy it as a web app that executes as "Me", with access for "Anyone".

## Updating

After changing a file, choose Deploy, Manage deployments, Edit, New version. The link stays the same.

## Tests

`npm test` runs the code against stand-ins for the Google services. It needs Node 22 and no installs.
