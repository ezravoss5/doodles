// Referral fee dashboard: one Cloudflare Worker, two D1 databases.
// SRC = site-forge's portfolio-dashboard database (company, site, connected sites). Read only.
// DB  = this dashboard's own database (referral % per merchant row).
import APP from "./index.html";

const COOKIE = "rv";
const EDIT_COOKIE = "re";
const enc = new TextEncoder();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function html(body, status = 200, extra = {}) {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "referrer-policy": "same-origin",
      ...extra,
    },
  });
}

async function hmac(env, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(env.REFERRAL_PASSCODE), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Constant-time compare via HMAC of both sides.
async function sameText(env, a, b) {
  const [x, y] = await Promise.all([hmac(env, "cmp:" + a), hmac(env, "cmp:" + b)]);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}

async function authed(req, env) {
  if (!env.REFERRAL_PASSCODE) return false;
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})`).exec(req.headers.get("cookie") ?? "");
  if (!m) return false;
  return sameText(env, m[1], await hmac(env, "view"));
}

// Editing needs its own unlock. EDIT_PASSCODE if set, otherwise the view passcode.
function editPass(env) { return env.EDIT_PASSCODE || env.REFERRAL_PASSCODE || ""; }
async function editToken(env) { return hmac(env, "edit:" + editPass(env)); }
async function canEdit(req, env) {
  if (!editPass(env)) return false;
  const m = new RegExp(`(?:^|;\\s*)${EDIT_COOKIE}=([0-9a-f]{64})`).exec(req.headers.get("cookie") ?? "");
  if (!m) return false;
  return sameText(env, m[1], await editToken(env));
}

function gatePage(msg = "") {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Processing admin</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&family=Saira+Semi+Condensed:wght@500;600&display=swap" rel="stylesheet">
<style>
:root{--base:#2b3036;--hi:#373d44;--lo:#1d2024;--ink:#dfe5ea;--mute:#96a1ab;--teal:#35c2b4;--orange:#f2913d}
*{box-sizing:border-box}html,body{height:100%}
body{margin:0;display:grid;place-items:center;background:var(--base);color:var(--ink);font:16px/1.5 Barlow,system-ui,sans-serif;padding:20px}
form{width:100%;max-width:380px;padding:36px 32px;border-radius:22px;background:var(--base);box-shadow:10px 10px 24px var(--lo),-10px -10px 24px var(--hi)}
h1{font:600 26px/1.2 "Saira Semi Condensed",sans-serif;margin:0 0 6px;letter-spacing:.01em}
p{margin:0 0 22px;color:var(--mute)}
.e{color:var(--orange);margin:-8px 0 18px}
input{width:100%;height:52px;border:0;border-radius:14px;padding:0 18px;font:inherit;font-size:17px;color:var(--ink);background:var(--base);box-shadow:inset 5px 5px 10px var(--lo),inset -5px -5px 10px var(--hi);outline:none}
input:focus-visible{box-shadow:inset 5px 5px 10px var(--lo),inset -5px -5px 10px var(--hi),0 0 0 2px var(--teal)}
button{margin-top:18px;width:100%;height:52px;border:0;border-radius:14px;font:600 17px "Saira Semi Condensed",sans-serif;letter-spacing:.02em;color:#10201f;background:var(--teal);box-shadow:6px 6px 14px var(--lo),-6px -6px 14px var(--hi);cursor:pointer}
button:active{box-shadow:inset 3px 3px 8px rgba(0,0,0,.35)}
button:focus-visible{outline:2px solid var(--orange);outline-offset:3px}
</style></head><body>
<form method="post" action="/unlock"><h1>Processing admin</h1><p>Enter the team passcode to open the dashboard.</p>${msg ? `<p class="e" role="alert">${msg}</p>` : ""}<input type="password" name="passcode" autocomplete="current-password" placeholder="Passcode" aria-label="Passcode" required autofocus><button>Open dashboard</button></form></body></html>`;
}

let tableReady = false;
async function ensureTable(env) {
  if (tableReady) return;
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS fees (id TEXT PRIMARY KEY, pct TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '', referrer TEXT NOT NULL DEFAULT '')").run();
  const cols = (await env.DB.prepare("PRAGMA table_info(fees)").all()).results.map((c) => c.name);
  for (const c of ["referrer", "proc_std", "proc_other"]) {
    if (!cols.includes(c)) await env.DB.prepare(`ALTER TABLE fees ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`).run();
  }
  tableReady = true;
}

async function listRows(env) {
  await ensureTable(env);
  const [src, fees] = await Promise.all([
    env.SRC.prepare("SELECT id, o, m, c, d, cs, s FROM rows ORDER BY o").all(),
    env.DB.prepare("SELECT id, pct, referrer, proc_std, proc_other, updated_at FROM fees").all(),
  ]);
  const byId = new Map(fees.results.map((f) => [f.id, f]));
  return src.results
    .filter((r) => (r.cs || "").trim() !== "") // owner, 2026-12-18: only merchants with connected sites
    .map((r) => {
      const f = byId.get(r.id);
      return {
        id: r.id,
        merchant: r.m || "",
        company: r.c || "",
        site: r.d || "",
        connected: r.cs || "",
        status: r.s || "",
        pct: f ? f.pct : "",
        referrer: f ? f.referrer || "" : "",
        proc_std: f ? f.proc_std || "" : "",
        proc_other: f ? f.proc_other || "" : "",
        updated: f ? f.updated_at : "",
      };
    });
}

// "" clears the value. Otherwise a number from 0 to 100 with at most 3 decimals.
function cleanPct(v) {
  const s = String(v ?? "").trim().replace(/%$/, "").trim();
  if (s === "") return "";
  if (!/^\d{1,3}(\.\d{1,3})?$/.test(s)) return null;
  const n = Number(s);
  if (n < 0 || n > 100) return null;
  return String(n);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === "/unlock" && req.method === "POST") {
      if (!env.REFERRAL_PASSCODE) return html(gatePage("The dashboard is locked until a passcode is set."), 403);
      let given = "";
      try { given = String((await req.formData()).get("passcode") ?? "").slice(0, 200); } catch {}
      if (!given || !(await sameText(env, given, env.REFERRAL_PASSCODE))) {
        await new Promise((r) => setTimeout(r, 600)); // slow down guessing
        return html(gatePage("That passcode didn't work. Try again."), 401);
      }
      return new Response(null, {
        status: 303,
        headers: { location: "/", "set-cookie": `${COOKIE}=${await hmac(env, "view")}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax` },
      });
    }

    if (path === "/lock" && req.method === "POST") {
      const h = new Headers({ location: "/" });
      h.append("set-cookie", `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
      h.append("set-cookie", `${EDIT_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`);
      return new Response(null, { status: 303, headers: h });
    }

    const ok = await authed(req, env);

    if (path.startsWith("/api/")) {
      if (!ok) return json({ error: "locked" }, 401);

      if (path === "/api/rows" && req.method === "GET") {
        return json({ rows: await listRows(env), canEdit: await canEdit(req, env) });
      }

      const sameOrigin = !req.headers.get("origin") || req.headers.get("origin") === url.origin;

      if (path === "/api/edit/unlock" && req.method === "POST") {
        if (!sameOrigin) return json({ error: "bad origin" }, 403);
        let body = {};
        try { body = await req.json(); } catch {}
        const given = String(body.passcode ?? "").slice(0, 200);
        if (!given || !(await sameText(env, given, editPass(env)))) {
          await new Promise((r) => setTimeout(r, 600));
          return json({ error: "That edit passcode didn't work." }, 401);
        }
        // Editing stays unlocked for 12 hours, then locks itself.
        return new Response(JSON.stringify({ canEdit: true }), {
          headers: { "content-type": "application/json", "set-cookie": `${EDIT_COOKIE}=${await editToken(env)}; Path=/; Max-Age=43200; HttpOnly; Secure; SameSite=Strict` },
        });
      }

      if (path === "/api/edit/lock" && req.method === "POST") {
        return new Response(JSON.stringify({ canEdit: false }), {
          headers: { "content-type": "application/json", "set-cookie": `${EDIT_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict` },
        });
      }

      const m = /^\/api\/fees\/([A-Za-z0-9_-]{1,64})$/.exec(path);
      if (m && req.method === "PUT") {
        if (!(await canEdit(req, env))) return json({ error: "Editing is locked. Unlock editing first." }, 403);
        // Same-origin writes only.
        const origin = req.headers.get("origin");
        if (origin && origin !== url.origin) return json({ error: "bad origin" }, 403);
        let body = {};
        try { body = await req.json(); } catch {}
        // Each field is optional; only the ones sent are changed.
        const sets = {};
        for (const k of ["pct", "proc_std", "proc_other"]) {
          if (!(k in body)) continue;
          const v = cleanPct(body[k]);
          if (v === null) return json({ error: "Enter a number from 0 to 100, up to 3 decimals." }, 400);
          sets[k] = v;
        }
        if ("referrer" in body) {
          sets.referrer = String(body.referrer ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
        }
        if (!Object.keys(sets).length) return json({ error: "Nothing to save" }, 400);
        const exists = await env.SRC.prepare("SELECT 1 FROM rows WHERE id=?").bind(m[1]).first();
        if (!exists) return json({ error: "Unknown merchant" }, 404);
        await ensureTable(env);
        const now = new Date().toISOString();
        await env.DB.prepare("INSERT OR IGNORE INTO fees (id) VALUES (?)").bind(m[1]).run();
        const keys = Object.keys(sets); // only fixed names from above, never user-supplied
        await env.DB.prepare(`UPDATE fees SET ${keys.map((k) => `${k}=?`).join(", ")}, updated_at=? WHERE id=?`)
          .bind(...keys.map((k) => sets[k]), now, m[1]).run();
        const row = await env.DB.prepare("SELECT pct, referrer, proc_std, proc_other FROM fees WHERE id=?").bind(m[1]).first();
        return json({ id: m[1], ...row, updated: now });
      }

      return json({ error: "not found" }, 404);
    }

    if (path === "/" && req.method === "GET") {
      if (!env.REFERRAL_PASSCODE) return html(gatePage("The dashboard is locked until a passcode is set."), 403);
      return ok ? html(APP) : html(gatePage());
    }

    return html(gatePage(), 404);
  },
};
