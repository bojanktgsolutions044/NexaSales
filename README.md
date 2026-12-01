# NexaSales: AI Operations Map

The dashboard of Bojan's AI operations for KTG Solutions and Nexa Scale Advisors: one zoomable org chart of departments, scheduled tasks and skills, with a Run button on every process.

## What is in this repository

| File | What it is |
|---|---|
| `index.html` | The whole dashboard in one file (markup, styles and script). |

## How it runs today

The page is published as a Claude artifact and relies on features Claude provides to artifacts:

- Hidden rows are stored in the artifact database.
- Run buttons add a row to the "AI Operations Run Queue" Google Sheet through the Google Sheets connector. Four scheduled tasks in Claude check that sheet every 15 minutes and run the command.
- The Higgsfield credits chip reads the balance through the Higgsfield connector.

Opened outside Claude (for example from this repository), the chart and the explanations work, but Run, the Runs list and the credits chip do not, because those connectors are only available inside Claude.

## Planned: hosting on Railway

Goal: Run starts a Claude session within seconds.

1. A small server serves `index.html` behind a login.
2. Run sends the command to the server.
3. The server calls the Claude routine "fire" endpoint with a per-routine token kept as a Railway secret.

Not built yet. No secrets belong in this repository.
