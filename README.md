# NexaSales: AI Operations Map

The dashboard of Bojan's AI operations for KTG Solutions and Nexa Scale Advisors: one zoomable org chart of departments, scheduled tasks and skills, with a Run button on every process.

The same `public/index.html` runs in two places:

| Where | How Run works |
|---|---|
| Inside Claude (published artifact) | Adds a row to the "AI Operations Run Queue" Google Sheet. Scheduled tasks check it every 15 minutes. |
| On Railway (this repository) | The server starts a Claude task at once through its API trigger. |

## Files

| File | What it is |
|---|---|
| `server.js` | Small Node server, no dependencies: sign-in, the dashboard page, and `POST /api/run`. |
| `public/index.html` | The whole dashboard in one file. |
| `docs/routine-prompt.md` | The instructions to paste into the Claude task that Run starts. |
| `test.js` | End-to-end checks of the server. Run `npm test`. |

## Variables to set in Railway

| Variable | Needed | What it is |
|---|---|---|
| `DASH_PASSWORD` | Yes | The password for the sign-in page. Until it is set, the site shows "Setup needed" and serves nothing else. Use a long one. |
| `ROUTINE_FIRE_URL` | For Run | The full URL shown when you add an API trigger to the Claude task. |
| `ROUTINE_FIRE_TOKEN` | For Run | The token generated for that API trigger (starts with `sk-ant-oat01-`). Shown once. |
| `SESSION_SECRET` | No | Random text used to sign the sign-in cookie. Derived from the password when missing. |

Never commit these values. `.env` files are ignored by git.

## Safety

- Nothing of the dashboard is served without signing in.
- The token stays on the server and is never sent to the browser.
- `/api/run` accepts only the commands the dashboard knows, only from the dashboard's own page, and at most 10 per minute.
- Sign-in attempts are limited to 8 per 15 minutes per address.
- The Claude task checks the command again and keeps its own hard limits (Instantly drafts only, no emails sent, credits only when approved).

## What does not work on Railway

The Higgsfield credits chip and the queue status badges use Claude's connectors, which exist only inside Claude. On Railway the chip is hidden and the Runs list shows the runs started from that browser, each with a link to its Claude session. Rows removed from the chart are remembered per browser.

## Run locally

```
DASH_PASSWORD=something node server.js
```

Then open http://localhost:3000.
