"use strict";
/*
 * NexaSales dashboard server. No dependencies.
 *
 * - Serves the dashboard behind one password (DASH_PASSWORD).
 * - POST /api/run starts a Claude routine right away through its API trigger
 *   (ROUTINE_FIRE_URL + ROUTINE_FIRE_TOKEN). The token never reaches the browser.
 *
 * Without DASH_PASSWORD the server shows a setup notice and serves nothing else.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT) || 3000;
const PASSWORD = process.env.DASH_PASSWORD || "";
const FIRE_URL = process.env.ROUTINE_FIRE_URL || "";
const FIRE_TOKEN = process.env.ROUTINE_FIRE_TOKEN || "";
const SECRET = process.env.SESSION_SECRET || (PASSWORD ? crypto.createHash("sha256").update("nexasales:" + PASSWORD).digest("hex") : "");
const COOKIE = "nexa_session";
const SESSION_DAYS = 30;
const INDEX = path.join(__dirname, "public", "index.html");

/* Commands the dashboard may start. Mirrors the list in the routine's own instructions. */
const SLASH = ["hormozi-review", "reply-review", "media-strategist", "ad-research", "instantly-outreach", "proposalktg", "nexa-socialmedia", "amazon-article", "amazon-news", "amazon-backlinks", "lovable", "sop", "footballbet", "nba"];
const OPENERS = ["Run my scheduled task now:", "Create one image with Higgsfield", "Create a carousel of 5 to 7 slides with Higgsfield", "Create a short video with Higgsfield", "Dashboard test:"];
function allowed(cmd) {
  const m = /^\/([a-z-]+)(\s|$)/.exec(cmd);
  if (m) return SLASH.includes(m[1]);
  return OPENERS.some(o => cmd.startsWith(o));
}

function sign(value) { return crypto.createHmac("sha256", SECRET).update(value).digest("hex"); }
function makeSession() { const exp = String(Date.now() + SESSION_DAYS * 864e5); return exp + "." + sign(exp); }
function validSession(v) {
  if (!v || !SECRET) return false;
  const i = v.indexOf("."); if (i < 1) return false;
  const exp = v.slice(0, i), mac = v.slice(i + 1), good = sign(exp);
  if (mac.length !== good.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(good))) return false;
  return Number(exp) > Date.now();
}
function cookies(req) {
  const out = {};
  String(req.headers.cookie || "").split(";").forEach(p => { const i = p.indexOf("="); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return out;
}
function samePassword(given) {
  const a = crypto.createHash("sha256").update(String(given)).digest(), b = crypto.createHash("sha256").update(PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

/* Small in-memory limits: login attempts per address, and runs per minute. */
const tries = new Map();
function tooMany(key, max, windowMs) {
  const now = Date.now(), list = (tries.get(key) || []).filter(t => now - t < windowMs);
  list.push(now); tries.set(key, list);
  return list.length > max;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of tries) if (!v.some(t => now - t < 36e5)) tries.delete(k); }, 6e5).unref();

function clientIp(req) { return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim(); }
function sameOrigin(req) {
  const origin = req.headers.origin; if (!origin) return false;
  try { return new URL(origin).host === req.headers.host; } catch (e) { return false; }
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", c => { size += c.length; if (size > limit) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const SECURITY = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow"
};
function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({ "Content-Type": "text/html; charset=utf-8" }, SECURITY, headers || {}));
  res.end(body);
}
function json(res, status, obj) { send(res, status, JSON.stringify(obj), { "Content-Type": "application/json; charset=utf-8" }); }

const SHELL = (title, inner) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#11151c;color:#f4f1ea;font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{width:min(92vw,360px);padding:28px 24px;background:#1a2029;border:1px solid #2c3440;border-radius:16px}
h1{font-size:19px;margin:0 0 6px}p{margin:0 0 16px;color:#aab3c0;font-size:14px}
label{display:block;font-size:13px;font-weight:600;margin-bottom:6px}
input{width:100%;box-sizing:border-box;font:inherit;padding:11px 12px;border-radius:10px;border:1px solid #3a4452;background:#11151c;color:inherit}
input:focus-visible,button:focus-visible{outline:2px solid #f26a2e;outline-offset:2px}
button{width:100%;margin-top:14px;height:44px;border:0;border-radius:10px;background:#f26a2e;color:#fff;font:inherit;font-weight:600;cursor:pointer}
.err{color:#ff9d8a;font-size:14px;margin:12px 0 0}code{background:#11151c;padding:1px 5px;border-radius:5px;font-size:13px}</style></head><body><main>${inner}</main></body></html>`;

const LOGIN = msg => SHELL("Sign in", `<h1>AI Operations Map</h1><p>Sign in to open the dashboard.</p>
<form method="post" action="/login"><label for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus><button type="submit">Sign in</button></form>${msg ? `<p class="err" role="alert">${msg}</p>` : ""}`);

const SETUP = SHELL("Setup needed", `<h1>Setup needed</h1><p>This dashboard is not open yet. Set the variable <code>DASH_PASSWORD</code> for this service in Railway. It then restarts and shows the sign-in page.</p>`);

function page() {
  const html = fs.readFileSync(INDEX, "utf8");
  const boot = `<script>window.NEXA_HOSTED = ${JSON.stringify({ fire: Boolean(FIRE_URL && FIRE_TOKEN) })};</script>`;
  return html.replace("<head>", "<head>\n<meta name=\"robots\" content=\"noindex\">\n" + boot);
}

async function fire(text) {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch(FIRE_URL, {
      method: "POST", signal: ctl.signal,
      headers: { "Authorization": "Bearer " + FIRE_TOKEN, "anthropic-version": "2023-06-01", "anthropic-beta": "experimental-cc-routine-2026-04-01", "Content-Type": "application/json" },
      body: JSON.stringify({ text })
    });
    let body = {}; try { body = await r.json(); } catch (e) {}
    return { status: r.status, body, retryAfter: r.headers.get("retry-after") };
  } finally { clearTimeout(timer); }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/healthz") return send(res, 200, "ok", { "Content-Type": "text/plain" });
    if (!PASSWORD) return send(res, 503, SETUP);

    const authed = validSession(cookies(req)[COOKIE]);

    if (url.pathname === "/login" && req.method === "POST") {
      if (tooMany("login:" + clientIp(req), 8, 15 * 6e4)) return send(res, 429, LOGIN("Too many attempts. Wait 15 minutes and try again."));
      const form = new URLSearchParams(await readBody(req, 4096));
      if (!samePassword(form.get("password") || "")) return send(res, 401, LOGIN("That password is not right."));
      return send(res, 303, "", { "Location": "/", "Set-Cookie": `${COOKIE}=${encodeURIComponent(makeSession())}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}` });
    }
    if (url.pathname === "/logout") return send(res, 303, "", { "Location": "/", "Set-Cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });

    if (url.pathname.startsWith("/api/")) {
      if (!authed) return json(res, 401, { error: "signed_out", message: "You are signed out. Reload the page and sign in again." });
      if (url.pathname === "/api/status" && req.method === "GET") return json(res, 200, { fire: Boolean(FIRE_URL && FIRE_TOKEN) });
      if (url.pathname === "/api/run" && req.method === "POST") {
        if (!sameOrigin(req) || req.headers["x-requested-with"] !== "nexa-dashboard") return json(res, 403, { error: "forbidden", message: "This request did not come from the dashboard." });
        if (!FIRE_URL || !FIRE_TOKEN) return json(res, 503, { error: "not_configured", message: "Instant Run is not set up yet. Add ROUTINE_FIRE_URL and ROUTINE_FIRE_TOKEN in Railway." });
        if (tooMany("run", 10, 6e4)) return json(res, 429, { error: "slow_down", message: "Too many runs in one minute. Wait a moment." });
        let data; try { data = JSON.parse(await readBody(req, 70000)); } catch (e) { return json(res, 400, { error: "bad_request", message: "The request could not be read." }); }
        const command = String(data.command || "").trim(), name = String(data.name || "").slice(0, 120), row = String(data.row || "").slice(0, 60);
        if (!command || command.length > 20000) return json(res, 400, { error: "bad_request", message: "The command is empty or too long." });
        if (!allowed(command)) return json(res, 400, { error: "not_allowed", message: "That is not a dashboard command, so nothing was started." });
        const text = `DASHBOARD RUN\nRow: ${row}\nName: ${name}\nReal changes: ${data.real ? "yes" : "no"}\nCommand:\n${command}`;
        const out = await fire(text);
        if (out.status === 200) return json(res, 200, { ok: true, sessionUrl: String(out.body.claude_code_session_url || ""), sessionId: String(out.body.claude_code_session_id || "") });
        const why = { 400: "Claude refused the request. The task may be paused.", 401: "The token is wrong or was replaced. Generate a new one in Claude and update ROUTINE_FIRE_TOKEN in Railway.", 403: "This Claude account may not use this feature.", 404: "The task was not found. Check ROUTINE_FIRE_URL.", 429: "The hourly limit for starting runs is reached. Try again later.", 503: "Claude is busy right now. Try again in a minute." }[out.status] || "Claude could not start the run.";
        console.error("fire failed", out.status, out.body && out.body.error && out.body.error.type);
        return json(res, 502, { error: "fire_failed", upstream: out.status, message: why, retryAfter: out.retryAfter || null });
      }
      return json(res, 404, { error: "not_found", message: "No such address." });
    }

    if (url.pathname === "/" && (req.method === "GET" || req.method === "HEAD")) {
      if (!authed) return send(res, 200, LOGIN(""));
      return send(res, 200, page(), { "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
    }
    return send(res, 404, SHELL("Not found", `<h1>Not found</h1><p><a href="/" style="color:#f26a2e">Back to the dashboard</a></p>`));
  } catch (e) {
    console.error("request failed", e && e.message);
    if (!res.headersSent) json(res, 500, { error: "server_error", message: "Something went wrong on the server." }); else res.end();
  }
});
server.listen(PORT, () => console.log(`NexaSales dashboard listening on ${PORT}. Password set: ${Boolean(PASSWORD)}. Instant Run set: ${Boolean(FIRE_URL && FIRE_TOKEN)}.`));
