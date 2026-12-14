/* FĀL · اوراکل شب — Cloudflare Worker (Pages-style) + D1. */

var FREE_PER_DAY = 3;
var PRO_DAYS = 30;
var MS_DAY = 86400000;
var WALLET = "0xC2e3520B2e0F9C651b93301f027914A698F7A21a";
var USDT = "0x55d398326f99059fF775485246999027B3197955"; /* USDT on BSC */
var MIN_AMOUNT = 2.9;
var RPCS = ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.binance.org"];

function db(env) { return env.DB; }

function json(data, status) {
  status = status || 200;
  return new Response(JSON.stringify(data), {
    status: status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

async function ensureDb(env) {
  var d = db(env);
  await d.prepare("CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, pro_until INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, last_seen INTEGER NOT NULL)").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS reads (device TEXT NOT NULL, day TEXT NOT NULL, key TEXT NOT NULL, PRIMARY KEY (device, day, key))").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS tx (hash TEXT PRIMARY KEY, device TEXT NOT NULL, amount REAL NOT NULL, to_addr TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS codes (code TEXT PRIMARY KEY, days INTEGER NOT NULL, used_by TEXT, used_at INTEGER)").run();
  await d.prepare("CREATE TABLE IF NOT EXISTS ev (e TEXT NOT NULL, r TEXT NOT NULL, ts INTEGER NOT NULL)").run();
}

function dayKey() { return new Date().toISOString().slice(0, 10); }

function newDeviceId() {
  var b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return Array.from(b).map(function (x) { return (x + 256).toString(16).slice(1); }).join("");
}

async function getDevice(env, id) {
  var d = db(env);
  var row = id ? await d.prepare("SELECT id, pro_until FROM devices WHERE id = ?").bind(id).first() : null;
  if (!row) {
    id = newDeviceId();
    await d.prepare("INSERT INTO devices (id, pro_until, created, last_seen) VALUES (?,?,?,?)")
      .bind(id, 0, Date.now(), Date.now()).run();
    return { id: id, pro_until: 0 };
  }
  await d.prepare("UPDATE devices SET last_seen = ? WHERE id = ?").bind(Date.now(), id).run();
  return row;
}

function isProRow(row) { return (row.pro_until || 0) > Date.now(); }

/* ---------- /api/me ---------- */
async function handleMe(env, body) {
  await ensureDb(env);
  var row = await getDevice(env, body && body.id);
  return json({ id: row.id, pro: isProRow(row), until: row.pro_until || 0 });
}

/* ---------- /api/read ---------- */
async function handleRead(env, body) {
  await ensureDb(env);
  var row = await getDevice(env, body && body.id);
  var id = row.id;
  var key = (body && body.key) || "";
  var pro = isProRow(row);
  if (pro) return json({ id: id, ok: true, pro: true, until: row.pro_until });
  if (!key) return json({ id: id, ok: false, error: "nokey", pro: false, until: 0 });
  var day = dayKey();
  var d = db(env);
  var seen = await d.prepare("SELECT 1 FROM reads WHERE device=? AND day=? AND key=?").bind(id, day, key).first();
  if (seen) return json({ id: id, ok: true, pro: false, until: 0 });
  var count = await d.prepare("SELECT COUNT(*) AS c FROM reads WHERE device=? AND day=?").bind(id, day).first();
  var n = (count && count.c) || 0;
  if (n >= FREE_PER_DAY) return json({ id: id, ok: false, error: "limit", pro: false, until: 0 });
  await d.prepare("INSERT OR IGNORE INTO reads (device, day, key) VALUES (?,?,?)").bind(id, day, key).run();
  return json({ id: id, ok: true, pro: false, until: 0 });
}

/* ---------- /api/verify (USDT on BSC) ---------- */
async function rpcCall(method, params) {
  for (var i = 0; i < RPCS.length; i++) {
    try {
      var r = await fetch(RPCS[i], {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params })
      });
      var j = await r.json();
      if (j && j.result !== undefined) return j.result;
    } catch (e) {}
  }
  throw new Error("rpc");
}

async function handleVerify(env, body) {
  await ensureDb(env);
  var row = await getDevice(env, body && body.id);
  var id = row.id;
  var hash = String((body && body.tx) || "").trim();
  if (!/^0x[a-fA-F0-9]{64}$/.test(hash)) return json({ ok: false, error: "invalid" }, 400);
  var d = db(env);
  var used = await d.prepare("SELECT 1 FROM tx WHERE hash=? AND used=1").bind(hash).first();
  if (used) return json({ ok: false, error: "used" }, 400);
  var receipt = await rpcCall("eth_getTransactionReceipt", [hash]);
  if (!receipt || receipt.status !== "0x1") return json({ ok: false, error: "notfound" }, 400);
  var tx = await rpcCall("eth_getTransactionByHash", [hash]);
  if (!tx) return json({ ok: false, error: "notfound" }, 400);
  /* Decode ERC20 transfer to our wallet. */
  var to = (tx.to || "").toLowerCase();
  if (to !== USDT.toLowerCase()) return json({ ok: false, error: "invalid" }, 400);
  var input = String(tx.input || "");
  if (!input.startsWith("0xa9059cbb")) return json({ ok: false, error: "invalid" }, 400);
  var amountHex = input.slice(-64);
  var amount = parseInt(amountHex, 16) / 1e18;
  var recipient = "0x" + input.slice(34, 74);
  if (recipient.toLowerCase() !== WALLET.toLowerCase()) return json({ ok: false, error: "invalid" }, 400);
  if (amount < MIN_AMOUNT) return json({ ok: false, error: "invalid" }, 400);
  /* One transaction, one premium. */
  await d.prepare("INSERT OR IGNORE INTO tx (hash, device, amount, to_addr, used, created) VALUES (?,?,?,?,1,?)")
    .bind(hash, id, amount, recipient, Date.now()).run();
  var until = Date.now() + PRO_DAYS * MS_DAY;
  await d.prepare("UPDATE devices SET pro_until = ? WHERE id = ?").bind(until, id).run();
  return json({ ok: true, pro: true, until: until });
}

/* ---------- /api/redeem (activation code) ---------- */
async function handleRedeem(env, body) {
  await ensureDb(env);
  var row = await getDevice(env, body && body.id);
  var id = row.id;
  var code = String((body && body.code) || "").trim().toUpperCase();
  if (!/^FAL-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) return json({ ok: false, error: "bad" }, 400);
  var d = db(env);
  var c = await d.prepare("SELECT code, days, used_by FROM codes WHERE code = ?").bind(code).first();
  if (!c) return json({ ok: false, error: "bad" }, 400);
  if (c.used_by) return json({ ok: false, error: "used" }, 400);
  await d.prepare("UPDATE codes SET used_by = ?, used_at = ? WHERE code = ?").bind(id, Date.now(), code).run();
  var cur = isProRow(row) ? row.pro_until : Date.now();
  var until = cur + (c.days || PRO_DAYS) * MS_DAY;
  await d.prepare("UPDATE devices SET pro_until = ? WHERE id = ?").bind(until, id).run();
  return json({ ok: true, pro: true, until: until });
}

/* ---------- /api/admin/code ---------- */
async function handleAdminCode(env, request) {
  await ensureDb(env);
  var key = request.headers.get("x-admin-key");
  if (!key || key !== env.ADMIN_KEY) return json({ ok: false, error: "unauthorized" }, 403);
  var body = await request.json().catch(function () { return {}; });
  var n = Math.max(1, Math.min(50, Number(body.n) || 1));
  var days = Math.max(1, Math.min(365, Number(body.days) || PRO_DAYS));
  var out = [];
  var d = db(env);
  for (var i = 0; i < n; i++) {
    var code = "FAL-" + rand4() + "-" + rand4();
    await d.prepare("INSERT INTO codes (code, days, used_by, used_at) VALUES (?,?,NULL,NULL)").bind(code, days).run();
    out.push(code);
  }
  return json({ ok: true, codes: out });
}

function rand4() {
  var chars = "ABCDEFGHJKLMNPQRTUVWXY23456789";
  var s = "";
  for (var i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

/* ---------- /api/ev (anonymous) ---------- */
async function handleEv(env, body) {
  await ensureDb(env);
  var e = String((body && body.e) || "").slice(0, 16);
  var r = String((body && body.r) || "").slice(0, 16);
  if (!e) return json({ ok: false }, 400);
  await db(env).prepare("INSERT INTO ev (e, r, ts) VALUES (?,?,?)").bind(e, r, Date.now()).run();
  return json({ ok: true }, 202);
}

/* ---------- /api/stats ---------- */
async function handleStats(env) {
  await ensureDb(env);
  var d = db(env);
  var rows = await d.prepare("SELECT substr(datetime(ts/1000,'unixepoch'),1,10) AS d, e, r, COUNT(*) AS c FROM ev GROUP BY d, e, r ORDER BY d DESC LIMIT 500").all();
  var days = {};
  (rows.results || []).forEach(function (row) {
    if (!days[row.d]) days[row.d] = { d: row.d, rite: 0, reading: 0, paywall: 0, rites: {} };
    if (row.e === "rite") days[row.d].rite += row.c;
    else if (row.e === "reading") days[row.d].reading += row.c;
    else if (row.e === "paywall") days[row.d].paywall += row.c;
    if (row.r) days[row.d].rites[row.r] = (days[row.d].rites[row.r] || 0) + row.c;
  });
  return json({ days: Object.keys(days).sort().reverse().slice(0, 14).map(function (k) { return days[k]; }) });
}

/* ---------- assets ---------- */
var MIME = {
  "html": "text/html; charset=utf-8",
  "js": "application/javascript; charset=utf-8",
  "css": "text/css; charset=utf-8",
  "json": "application/json; charset=utf-8",
  "svg": "image/svg+xml",
  "png": "image/png",
  "webmanifest": "application/manifest+json",
  "txt": "text/plain; charset=utf-8",
  "xml": "application/xml; charset=utf-8"
};

function mimeFor(path) {
  var ext = (path.split(".").pop() || "").toLowerCase();
  return MIME[ext] || "application/octet-stream";
}

/* Embedded asset store, populated at deploy time by the build. */
var ASSETS = {};

function asset(path) {
  /* normalize */
  if (!path || path === "/") path = "/index.html";
  if (path.endsWith("/")) path = path + "index.html";
  var key = path.replace(/^\//, "");
  if (ASSETS[key]) return ASSETS[key];
  /* directory index fallback */
  if (!key.includes(".")) {
    var idx = ASSETS[key + "/index.html"];
    if (idx) return idx;
  }
  return null;
}

async function handleRequest(request, env) {
  await ensureDb(env).catch(function () {});
  var url = new URL(request.url);
  var path = url.pathname;

  if (path === "/api/me" && request.method === "POST") return handleMe(env, await request.json().catch(function () { return {}; }));
  if (path === "/api/read" && request.method === "POST") return handleRead(env, await request.json().catch(function () { return {}; }));
  if (path === "/api/verify" && request.method === "POST") return handleVerify(env, await request.json().catch(function () { return {}; }));
  if (path === "/api/redeem" && request.method === "POST") return handleRedeem(env, await request.json().catch(function () { return {}; }));
  if (path === "/api/admin/code" && request.method === "POST") return handleAdminCode(env, request);
  if (path === "/api/ev" && request.method === "POST") return handleEv(env, await request.json().catch(function () { return {}; }));
  if (path === "/api/stats" && request.method === "GET") return handleStats(env);
  if (path === "/api/stats" && request.method !== "GET") return json({ error: "method" }, 405);

  /* static */
  var a = asset(path);
  if (a) {
    return new Response(a.body, { status: 200, headers: { "Content-Type": a.type, "Cache-Control": a.cache } });
  }
  /* SPA fallback for unknown paths */
  var fallback = asset("/index.html");
  if (fallback) return new Response(fallback.body, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
  return new Response("Not found", { status: 404 });
}

export default {
  async fetch(request, env, ctx) {
    try { return await handleRequest(request, env); }
    catch (e) { return json({ error: "server", detail: String(e && e.message || e) }, 500); }
  }
};
