// The helper's own page inside Home Assistant ("Essentials keys" in the sidebar). Home Assistant shows it
// through ingress: only signed-in Home Assistant admins reach it, and only from Home Assistant's
// ingress address. Here, and only here, a phone is approved. H0me has no way to reach this page.
import { createServer } from "node:http";
import { log } from "./log.mjs";

const PORT = 8099;
// Home Assistant's ingress proxy (Supervisor network): nothing else may use this page
const INGRESS = "172.30.32.2";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const when = (ms) => new Date(ms).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

function page({ keys, cutOff, connected, piCode }) {
  const waiting = keys.waiting();
  const approved = keys.data.approved;
  const row = (p, buttons) => `
    <li><div><b class="code">${esc(p.code)}</b><span>${esc(p.name)} · ${esc(when(p.at))}</span></div>
    <div class="btns">${buttons}</div></li>`;
  const button = (action, code, label, kind = "") =>
    `<form method="post" action="${action}"><input type="hidden" name="code" value="${esc(code)}"><button class="${kind}">${label}</button></form>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Essentials keys</title><style>
:root{color-scheme:dark;font:15px/1.45 system-ui,sans-serif;background:#111113;color:#e4e4e7}
body{max-width:640px;margin:0 auto;padding:24px 16px}h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;color:#a1a1aa;margin:28px 0 8px;font-weight:600}
p{color:#a1a1aa;margin:0 0 12px}ul{list-style:none;padding:0;margin:0;display:grid;gap:8px}
li{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#1c1c1f;border:1px solid #27272a;border-radius:14px;padding:12px 14px}
li span{display:block;color:#a1a1aa;font-size:13px}.code{font:600 18px ui-monospace,monospace;letter-spacing:.06em}
.btns{display:flex;gap:6px}button{font:inherit;font-weight:600;border:0;border-radius:999px;padding:8px 14px;background:#27272a;color:#e4e4e7;cursor:pointer}
button.go{background:#e4e4e7;color:#111113}button.bad{background:#3f1d1d;color:#fca5a5}.empty{color:#71717a;padding:4px 2px}
.state{display:inline-block;border-radius:999px;padding:4px 10px;font-size:13px;font-weight:600;background:#1c1c1f;border:1px solid #27272a}
.off{color:#fca5a5;border-color:#7f1d1d}.on{color:#86efac}
</style></head><body>
<h1>Essentials keys</h1>
<p>Phones listed here may control the room through H0me. Approve a phone only if its code matches the one in the House app.</p>
<span class="state ${cutOff ? "off" : connected ? "on" : ""}">${
    cutOff ? "H0me cut off (switch it back in Home Assistant: H0me cut off)" : connected ? "Connected to H0me" : "Not connected to H0me"
  }</span>
<h2>Pi code</h2>
<p>The House app shows this code under Location before it sends where your phone is. If the two match, only this Pi can read it.</p>
<span class="state"><b class="code">${esc(piCode)}</b></span>
<h2>Waiting for approval</h2>
${waiting.length ? `<ul>${waiting.map((w) => row(w, button("approve", w.code, "Approve", "go") + button("decline", w.code, "Decline"))).join("")}</ul>` : `<p class="empty">No phone is waiting. In the House app: Settings → This phone's key.</p>`}
<h2>Approved phones</h2>
${approved.length ? `<ul>${approved.map((p) => row(p, button("remove", p.code, "Remove", "bad"))).join("")}</ul>` : `<p class="empty">None yet. Until one is approved, H0me works without signatures, as before.</p>`}
${approved.length ? `<p style="margin-top:16px">Only signed orders from these phones are done. Claude and the website can only look.</p>` : ""}
</body></html>`;
}

/** @param {{ keys: import("./keys.mjs").Keys, status: () => { cutOff: boolean, connected: boolean, piCode: string } }} deps */
export function startPanel({ keys, status }) {
  const server = createServer((req, res) => {
    const from = req.socket.remoteAddress ?? "";
    if (from !== INGRESS && from !== `::ffff:${INGRESS}`) {
      res.writeHead(403).end();
      return;
    }
    if (req.method === "GET") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "SAMEORIGIN" });
      res.end(page({ keys, ...status() }));
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1000) req.destroy();
    });
    req.on("end", () => {
      const code = new URLSearchParams(body).get("code") ?? "";
      const action = (req.url ?? "").split("?")[0].split("/").pop();
      if (action === "approve" && keys.approve(code)) log(`Phone ${code} approved: from now on only signed actions are done`);
      else if (action === "decline") keys.decline(code);
      else if (action === "remove") {
        keys.remove(code);
        log(`Phone ${code} removed`);
      }
      res.writeHead(303, { location: "./" }).end();
    });
  });
  server.listen(PORT, () => log(`Keys page ready (Home Assistant sidebar: Essentials keys)`));
  return server;
}
