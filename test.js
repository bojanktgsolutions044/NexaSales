"use strict";
/* End-to-end check of the server against a stand-in for the Claude endpoint. Run: npm test */
const http = require("http");
const { spawn } = require("child_process");
const assert = require("assert");

const fired = [];
const mock = http.createServer((req, res) => {
  let b = ""; req.on("data", c => b += c); req.on("end", () => {
    fired.push({ auth: req.headers.authorization, version: req.headers["anthropic-version"], body: JSON.parse(b || "{}") });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ type: "routine_fire", claude_code_session_id: "session_test", claude_code_session_url: "https://claude.ai/code/session_test" }));
  });
});
const wait = ms => new Promise(r => setTimeout(r, ms));
function start(env) {
  const child = spawn(process.execPath, ["server.js"], { env: Object.assign({ PATH: process.env.PATH }, env), stdio: "ignore" });
  return child;
}
async function main() {
  await new Promise(r => mock.listen(4801, r));
  // 1. no password: nothing is served
  let s = start({ PORT: "4802" }); await wait(500);
  let r = await fetch("http://127.0.0.1:4802/"); assert.strictEqual(r.status, 503); assert.ok(!(await r.text()).includes("DEPTS"));
  s.kill();
  // 2. with password and token
  s = start({ PORT: "4803", DASH_PASSWORD: "correct horse", ROUTINE_FIRE_URL: "http://127.0.0.1:4801/fire", ROUTINE_FIRE_TOKEN: "sk-ant-oat01-test" }); await wait(500);
  const base = "http://127.0.0.1:4803";
  r = await fetch(base + "/"); let t = await r.text(); assert.ok(t.includes("Sign in") && !t.includes("DEPTS"), "dashboard must not be served signed out");
  r = await fetch(base + "/api/run", { method: "POST" }); assert.strictEqual(r.status, 401);
  r = await fetch(base + "/login", { method: "POST", body: "password=wrong", headers: { "Content-Type": "application/x-www-form-urlencoded" }, redirect: "manual" }); assert.strictEqual(r.status, 401);
  r = await fetch(base + "/login", { method: "POST", body: "password=correct+horse", headers: { "Content-Type": "application/x-www-form-urlencoded" }, redirect: "manual" }); assert.strictEqual(r.status, 303);
  const cookie = r.headers.get("set-cookie").split(";")[0]; assert.ok(/HttpOnly/.test(r.headers.get("set-cookie")));
  r = await fetch(base + "/", { headers: { cookie } }); t = await r.text(); assert.ok(t.includes("DEPTS") && t.includes("NEXA_HOSTED"), "dashboard served after sign in"); assert.ok(!t.includes("sk-ant-oat01"), "token must never reach the page");
  const H = { cookie, "Content-Type": "application/json", "X-Requested-With": "nexa-dashboard", Origin: base };
  r = await fetch(base + "/api/run", { method: "POST", headers: Object.assign({}, H, { Origin: "https://evil.example" }), body: JSON.stringify({ command: "/nba" }) }); assert.strictEqual(r.status, 403, "cross-site request refused");
  r = await fetch(base + "/api/run", { method: "POST", headers: H, body: JSON.stringify({ command: "delete everything" }) }); assert.strictEqual(r.status, 400, "unknown command refused");
  r = await fetch(base + "/api/run", { method: "POST", headers: H, body: JSON.stringify({ command: "/instantly-activate now" }) }); assert.strictEqual(r.status, 400);
  assert.strictEqual(fired.length, 0);
  r = await fetch(base + "/api/run", { method: "POST", headers: H, body: JSON.stringify({ row: "sk-nba", name: "/nba", command: "/nba", real: false }) });
  const j = await r.json(); assert.strictEqual(r.status, 200); assert.strictEqual(j.sessionUrl, "https://claude.ai/code/session_test");
  assert.strictEqual(fired.length, 1); assert.strictEqual(fired[0].auth, "Bearer sk-ant-oat01-test"); assert.ok(fired[0].body.text.includes("Command:\n/nba"));
  // tampered cookie
  r = await fetch(base + "/api/status", { headers: { cookie: cookie.replace(/.$/, "0") } }); assert.strictEqual(r.status, 401);
  s.kill(); mock.close();
  console.log("All checks passed (" + fired.length + " run fired).");
}
main().catch(e => { console.error("FAILED:", e.message); process.exit(1); });
