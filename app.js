/* FĀL · اوراکل شب — app logic. No dependencies, no network calls. */
(function () {
  "use strict";

  var D = window.FAL;
  var S = D.strings;

  var state = { lang: "fa", type: null, last: null, seedName: "", seedName2: "", seedQ: "", pro: false, proUntil: 0 };

  /* ---------- helpers ---------- */

  function t(key) {
    var pack = S[state.lang] || S.fa;
    return pack[key] || S.fa[key] || key;
  }

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* cyrb128: a small string hash -> four 32-bit seeds */
  function hash(str) {
    var h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
    for (var i = 0, k; i < str.length; i++) {
      k = str.charCodeAt(i);
      h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
      h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
      h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
      h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }
    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
    h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
    h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
  }

  function rngFrom(str) {
    var a = hash(str)[0];
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }

  function shuffle(rng, arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  function dateKey() {
    var d = new Date();
    return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  }

  function prettyDate() {
    try {
      return new Intl.DateTimeFormat(state.lang === "fa" ? "fa-IR" : "en-GB", {
        day: "numeric", month: "long", year: "numeric"
      }).format(new Date());
    } catch (e) {
      return dateKey();
    }
  }

  function seedString(extra) {
    var seed = [state.type, (state.seedName || "").trim().toLowerCase(), (state.seedQ || "").trim().toLowerCase(), extra || "", dateKey()].join("|");
    /* The two-name rite adds the second name at the end, so every other rite keeps its old result. */
    if (state.type === "match") seed += "|" + (state.seedName2 || "").trim().toLowerCase();
    return seed;
  }

  function seal(seedText) {
    return el("div", "seal",
      "<span>✦</span><span>" + t("date") + ": <b>" + prettyDate() + "</b></span>" +
      "<span style=\"opacity:.45; font-family:var(--en); letter-spacing:.12em;\">" + seedText + "</span>");
  }

  /* ---------- payment + plan config ----------
     Direct USDT transfer to the seller wallet. The buyer sends USDT on BEP20,
     sends the transaction hash, and gets an activation key back. */
  var PAY = {
    wallet: "0xC2e3520B2e0F9C651b93301f027914A698F7A21a",
    net: "BEP20",
    amount: "2.99",
    price: { fa: "۲٫۹۹ دلار", en: "$2.99" },
    days: 30,
    telegram: "littleangel963",
    freePerDay: 3,
    /* Local payment: card-to-card in toman. Add the 16-digit card to show it on the page; empty means the buyer gets it on Telegram. */
    toman: 199000,
    card: ""
  };

  function store(key, value) {
    try {
      if (value === undefined) return localStorage.getItem(key);
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
    return null;
  }

  /* ---------- plan, from the server ----------
     Premium, quota and codes live in D1. The browser only mirrors the answer,
     so editing localStorage cannot unlock anything. */
  function deviceId() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem("fal-device") || "null"); } catch (e) { saved = null; }
    if (typeof saved === "string" && /^[a-f0-9]{24}$/.test(saved)) return saved;
    var made = "";
    try {
      var b = new Uint8Array(12);
      window.crypto.getRandomValues(b);
      for (var i = 0; i < b.length; i++) made += (b[i] + 256).toString(16).slice(1);
    } catch (e) {
      made = (Date.now().toString(16) + Math.random().toString(16).slice(2) + "0000000000000000").slice(0, 24);
    }
    try { localStorage.setItem("fal-device", JSON.stringify(made)); } catch (e) {}
    return made;
  }

  function api(path, body) {
    return fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    }).then(function (r) { return r.json(); });
  }

  function applyPlan(res) {
    if (!res || typeof res.pro !== "boolean") return;
    state.pro = res.pro;
    state.proUntil = Number(res.until) || 0;
    if (typeof res.id === "string" && /^[a-f0-9]{24}$/.test(res.id)) {
      try { localStorage.setItem("fal-device", JSON.stringify(res.id)); } catch (e) {}
    }
    updateChips();
    renderPro();
    renderHistory();
  }

  function refreshPlan() {
    return api("/api/me", { id: deviceId() }).then(applyPlan).catch(function () {});
  }

  function proUntil() { return state.proUntil; }

  function isPro() { return !!state.pro && proUntil() > Date.now(); }

  function proEndText() {
    if (!proUntil()) return "";
    try {
      return new Intl.DateTimeFormat(state.lang === "fa" ? "fa-IR" : "en-GB", {
        day: "numeric", month: "long"
      }).format(new Date(proUntil()));
    } catch (e) {
      return new Date(proUntil()).toISOString().slice(0, 10);
    }
  }

  /* Offline: only the free daily count of this device, and no premium. */
  function localAllow(key) {
    var rec = readUse();
    if (key && rec.k.indexOf(key) !== -1) return true;
    if (rec.n >= PAY.freePerDay) return false;
    rec.n += 1;
    if (key) rec.k.push(key);
    store("fal-use", rec);
    updateChips();
    return true;
  }

  /* The server says yes or no. If it cannot be reached, the free tier applies. */
  function mayRead(key) {
    return api("/api/read", { id: deviceId(), key: key })
      .then(function (res) {
        if (res && typeof res.pro === "boolean") applyPlan(res);
        if (res && res.ok) return true;
        if (res && res.error) return localAllow(key);
        return false;
      })
      .catch(function () { return localAllow(key); });
  }

  function verifyPayment(hash) {
    return api("/api/verify", { id: deviceId(), tx: hash }).then(function (res) {
      if (res && res.ok) { applyPlan(res); return res; }
      throw new Error((res && res.error) || "net");
    });
  }

  function redeemCode(code) {
    return api("/api/redeem", { id: deviceId(), code: code }).then(function (res) {
      if (res && res.ok) { applyPlan(res); return res; }
      throw new Error((res && res.error) || "net");
    });
  }

  var usedCache = null;

  function num(n) {
    var s = String(n);
    return state.lang === "fa" ? s.replace(/[0-9]/g, function (d) { return "۰۱۲۳۴۵۶۷۸۹"[Number(d)]; }) : s;
  }

  function readUse() {
    var raw = store("fal-use");
    try { usedCache = raw ? JSON.parse(raw) : null; } catch (e) { usedCache = null; }
    if (!usedCache || usedCache.d !== dateKey()) return { d: dateKey(), n: 0, k: [] };
    return { d: usedCache.d, n: usedCache.n || 0, k: usedCache.k || [] };
  }

  function usedToday() { return readUse().n; }

  /* Same reading twice in one day does not use a second free reading. */
  function bumpUse(key) {
    var rec = readUse();
    if (key && rec.k.indexOf(key) !== -1) return;
    rec.n += 1;
    if (key) rec.k.push(key);
    store("fal-use", rec);
    updateChips();
  }

  function leftToday() {
    if (isPro()) return Infinity;
    return Math.max(0, PAY.freePerDay - usedToday());
  }

  function updateChips() {
    var chip = document.getElementById("quotaChip");
    var proBtn = document.getElementById("proBtn");
    if (chip) {
      if (isPro()) {
        chip.textContent = t("quotaPro");
        chip.style.color = "#a9f5c9";
        chip.style.borderColor = "rgba(169,245,201,.4)";
      } else {
        chip.textContent = t("quota").replace("{n}", num(usedToday())).replace("{m}", num(PAY.freePerDay));
        chip.style.color = "";
        chip.style.borderColor = "";
      }
    }
    if (proBtn) proBtn.classList.toggle("on", isPro());
  }

  /* ---------- history ---------- */

  function readHistory() {
    var raw = store("fal-hist");
    try { return raw ? JSON.parse(raw) : []; } catch (e) { return []; }
  }

  function addHistory(rec) {
    var list = readHistory();
    list.unshift(rec);
    store("fal-hist", list.slice(0, 40));
    renderHistory();
  }

  function renderHistory() {
    var box = document.getElementById("historyList");
    var locked = document.getElementById("historyLocked");
    var clear = document.getElementById("historyClear");
    if (!box) return;
    var list = readHistory();
    box.innerHTML = "";

    if (!list.length) {
      box.innerHTML = '<div class="hist-empty">' + t("historyEmpty") + "</div>";
      locked.hidden = true;
      clear.hidden = true;
      return;
    }

    var shown = isPro() ? list : list.slice(0, 3);
    shown.forEach(function (h) {
      var row = el("div", "hist-item");
      row.innerHTML =
        '<span class="hi-ico">' + (h.g || "✦") + "</span>" +
        '<span class="hi-main"><span class="hi-title">' + (state.lang === "fa" ? h.tf : h.te) + "</span>" +
        '<span class="hi-date">' + (state.lang === "fa" ? h.df : h.de) + "</span></span>";
      box.appendChild(row);
    });

    locked.hidden = isPro() || list.length <= 3;
    clear.hidden = false;
  }

  /* ---------- premium panel + paywall ---------- */

  function renderPro() {
    var list = document.getElementById("proList");
    var price = document.getElementById("proPrice");
    var active = document.getElementById("proActive");
    var buy = document.getElementById("buyBtn");
    if (!list) return;

    list.innerHTML = "";
    (S[state.lang].proList || []).forEach(function (line) {
      var li = document.createElement("li");
      li.textContent = line;
      list.appendChild(li);
    });
    price.textContent = PAY.price[state.lang];
    active.hidden = !isPro();
    buy.hidden = isPro();
    var end = document.getElementById("proActiveText");
    if (end) end.textContent = t("proActive").replace("{d}", proEndText());
  }

  /* Telegram is the sales channel: the buyer sends the transaction hash. */
  function tgPlainLink() {
    return "https://t.me/" + PAY.telegram;
  }

  function tgProofLink() {
    return tgPlainLink() + "?text=" + encodeURIComponent(proofText());
  }

  function setStatus(text, kind) {
    var s = document.getElementById("payStatus");
    if (!s) return;
    s.textContent = text || "";
    s.className = "status" + (kind ? " " + kind : "");
    s.hidden = !text;
  }

  function openPaywall(limitReached) {
    state.payLimit = !!limitReached;
    track("paywall", state.type || "");
    var modal = document.getElementById("paywall");
    var title = document.getElementById("payTitle");
    var text = document.getElementById("payText");
    var list = document.getElementById("payList");
    var price = document.getElementById("payPrice");

    title.textContent = limitReached ? t("limitTitle") : t("proTitle");
    text.textContent = limitReached
      ? t("limitText").replace("{m}", num(PAY.freePerDay))
      : t("proSub");
    list.innerHTML = "";
    (S[state.lang].proList || []).forEach(function (line) {
      var li = document.createElement("li");
      li.textContent = line;
      list.appendChild(li);
    });
    price.textContent = PAY.price[state.lang];
    setStatus("", "");
    var vs = document.getElementById("verifyStatus");
    if (vs) {
      vs.hidden = true;
      vs.textContent = "";
      vs.className = "cr-verify-status";
    }
    document.getElementById("payCrypto").hidden = true;
    var cardBox0 = document.getElementById("payCardBox");
    if (cardBox0) cardBox0.hidden = true;
    modal.hidden = false;
    document.body.style.overflow = "hidden";
  }

  /* Re-translate an open paywall without touching the typed key. */
  function refreshPaywall() {
    if (document.getElementById("paywall").hidden) return;
    document.getElementById("payTitle").textContent = state.payLimit ? t("limitTitle") : t("proTitle");
    document.getElementById("payText").textContent = state.payLimit
      ? t("limitText").replace("{m}", num(PAY.freePerDay))
      : t("proSub");
    document.getElementById("payPrice").textContent = PAY.price[state.lang];
    var cardAmountEl = document.getElementById("payCardAmount");
    if (cardAmountEl) cardAmountEl.textContent = cardAmount();
    var cardGet = document.getElementById("payCardGet");
    if (cardGet) cardGet.href = cardTgLink("ask");
    var cardSend = document.getElementById("payCardSend");
    if (cardSend) cardSend.href = cardTgLink("receipt");
    var list = document.getElementById("payList");
    list.innerHTML = "";
    (S[state.lang].proList || []).forEach(function (line) {
      var li = document.createElement("li");
      li.textContent = line;
      list.appendChild(li);
    });
  }

  function closePaywall() {
    document.getElementById("paywall").hidden = true;
    var img = document.getElementById("imgModal");
    if (!img || img.hidden) document.body.style.overflow = "";
  }

  function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
      }
    } catch (e) {}
    return new Promise(function (resolve) {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      resolve(ok);
    });
  }

  function proofText() {
    return "FĀL Premium — " + PAY.amount + " USDT per month\n" +
      "Network: " + PAY.net + "\n" +
      "Wallet: " + PAY.wallet + "\n" +
      "TXID: \n\n" +
      "Please send my key for 30 days.";
  }

  /* Draw the wallet address as an offline QR code, so a phone can scan it. */
  function showQr() {
    var wrap = document.getElementById("payQrWrap");
    var cv = document.getElementById("payQr");
    if (!wrap || !cv || !window.MiniQR) { if (wrap) wrap.hidden = true; return; }
    try {
      window.MiniQR.paint(cv, PAY.wallet, { size: 168, dark: "#0a0718", light: "#ffffff" });
      wrap.hidden = false;
    } catch (e) {
      wrap.hidden = true;
    }
  }

  function cardAmount() {
    var n = Number(PAY.toman).toLocaleString("en-US");
    return state.lang === "fa" ? num(n).replace(/,/g, "٬") + " تومان" : n + " toman";
  }

  function cardMsg(kind) {
    if (state.lang === "fa") {
      if (kind === "ask") return "سلام، شمارهٔ کارت برای پرداخت " + cardAmount() + " فال را می‌خواهم.";
      return "FĀL Premium — ۳۰ روز\nمبلغ: " + cardAmount() + "\nرسید کارت‌به‌کارت را فرستادم.";
    }
    if (kind === "ask") return "Hi, I need the card number to pay " + cardAmount() + " for FĀL.";
    return "FĀL Premium — 30 days\nAmount: " + cardAmount() + "\nHere is my card-to-card receipt.";
  }

  function cardTgLink(kind) {
    return tgPlainLink() + "?text=" + encodeURIComponent(cardMsg(kind));
  }

  function showCard() {
    document.getElementById("payCardAmount").textContent = cardAmount();
    var numRow = document.getElementById("payCardNumRow");
    if (PAY.card) {
      document.getElementById("payCardNum").textContent = PAY.card;
      numRow.hidden = false;
    } else {
      numRow.hidden = true;
    }
    document.getElementById("payCardGet").href = cardTgLink("ask");
    document.getElementById("payCardSend").href = cardTgLink("receipt");
    document.getElementById("payCrypto").hidden = true;
    document.getElementById("payCardBox").hidden = false;
    setStatus("", "");
  }

  function showCrypto() {
    document.getElementById("payAddr").textContent = PAY.wallet;
    document.getElementById("payAmount").textContent = PAY.amount + " USDT";
    document.getElementById("payNet").textContent = t("payNetVal");
    var cardBox = document.getElementById("payCardBox");
    if (cardBox) cardBox.hidden = true;
    document.getElementById("payCrypto").hidden = false;
    showQr();
    var tg = document.getElementById("payTg");
    if (tg) tg.href = tgProofLink();
    setStatus("", "");
  }

  

  /* ---------- anonymous counting ----------
     Three events only: rite opened, reading taken, paywall seen.
     Sends a name and a rite id. No name, no address, no device id. */
  function track(event, rite) {
    try {
      if (navigator.doNotTrack === "1" || window.doNotTrack === "1") return;
      var body = JSON.stringify({ e: event, r: (rite || "").toLowerCase() });
      if (navigator.sendBeacon) {
        navigator.sendBeacon("/api/ev", new Blob([body], { type: "application/json" }));
        return;
      }
      fetch("/api/ev", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body,
        keepalive: true
      }).catch(function () {});
    } catch (e) {}
  }

  /* ---------- card of the day ---------- */

  var dailyIndex = -1;

  function dailyCardData() {
    var rng = rngFrom("daily|" + dateKey());
    var idx = Math.floor(rng() * D.tarot.length);
    return { idx: idx, c: D.tarot[idx] };
  }

  function renderDaily(keepOpen) {
    var front = document.getElementById("dailyFront");
    var meaning = document.getElementById("dailyMeaning");
    var note = document.getElementById("dailyNote");
    var tap = document.getElementById("dailyTap");
    if (!front) return;

    var data = dailyCardData();
    dailyIndex = data.idx;
    var c = data.c;
    var fa = state.lang === "fa";
    front.innerHTML =
      '<div class="num">' + (c[6] || "") + "</div>" +
      '<div class="glyph">✦</div>' +
      "<div><div class=\"nm\">" + (fa ? c[1] : c[0]) + "</div>" +
      '<div class="kw">' + (fa ? c[2] : "") + "</div></div>";
    meaning.textContent = fa ? c[4] : c[3];
    meaning.hidden = !keepOpen;
    note.hidden = !keepOpen;
    tap.hidden = keepOpen;
    document.getElementById("dailyCard").classList.toggle("flipped", !!keepOpen);
  }

  /* ---------- zodiac ring ---------- */

  function buildRing() {
    var ring = document.getElementById("zRing");
    if (!ring) return;
    var glyphs = ["♈", "♉", "♊", "♋", "♌", "♍", "♎", "♏", "♐", "♑", "♒", "♓"];
    glyphs.forEach(function (g, i) {
      var d = document.createElement("div");
      d.className = "g";
      d.style.transform = "rotate(" + (i * 30) + "deg) translateY(-100px) rotate(" + (-i * 30) + "deg)";
      d.innerHTML = "<span>" + g + "\uFE0E</span>";
      ring.appendChild(d);
    });
  }

  /* ---------- stars ---------- */

  function makeStars() {
    var box = document.getElementById("stars");
    var frag = document.createDocumentFragment();
    for (var i = 0; i < 90; i++) {
      var s = document.createElement("i");
      var size = 1 + Math.random() * 1.8;
      s.style.left = Math.random() * 100 + "%";
      s.style.top = Math.random() * 100 + "%";
      s.style.width = size.toFixed(1) + "px";
      s.style.height = size.toFixed(1) + "px";
      s.style.animationDelay = (Math.random() * 5).toFixed(2) + "s";
      s.style.animationDuration = (3 + Math.random() * 4).toFixed(2) + "s";
      s.style.opacity = (0.15 + Math.random() * 0.45).toFixed(2);
      frag.appendChild(s);
    }
    box.appendChild(frag);
  }

  /* ---------- language ---------- */

  function applyLang() {
    var pack = S[state.lang];
    document.documentElement.lang = state.lang;
    document.documentElement.dir = pack.dir;
    document.title = state.lang === "fa" ? "فال · اوراکل شب — FĀL" : "FĀL — the Night Oracle";

    var nodes = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = t(nodes[i].getAttribute("data-i18n"));
    var htmlNodes = document.querySelectorAll("[data-i18n-html]");
    for (var j = 0; j < htmlNodes.length; j++) htmlNodes[j].innerHTML = t(htmlNodes[j].getAttribute("data-i18n-html"));

    document.getElementById("langBtn").textContent = state.lang === "fa" ? "EN" : "فا";
    document.getElementById("langBtn").setAttribute("lang", state.lang === "fa" ? "en" : "fa");

    renderTypes();
    if (state.type) {
      var type = D.types.filter(function (x) { return x.id === state.type; })[0];
      document.getElementById("rIcon").textContent = type.icon;
      document.getElementById("rTitle").textContent = t(type.title[0]);
      document.getElementById("rDesc").textContent = t(type.title[1]);
      // keep whatever is typed in the form, then rebuild it in the new language
      var ins = document.getElementById("rForm").querySelectorAll('input[type="text"]');
      if (ins[0]) state.seedName = ins[0].value;
      var ins2 = document.getElementById("rForm").querySelector('[name="fal-name2"]');
      if (ins2) state.seedName2 = ins2.value;
      else if (ins[1]) state.seedQ = ins[1].value;
      var selNow = document.getElementById("rForm").querySelector('[name="fal-sign"]');
      if (selNow) state.signIndex = Number(selNow.value) || 0;
      var bdNow = document.getElementById("rForm").querySelector('[name="fal-birth"]');
      if (bdNow && bdNow.value) state.birth = bdNow.value;
      renderForm();
      if (state.last) buildReading(false);
    }
    renderDaily(state.dailyOpen);
    renderHistory();
    renderPro();
    updateChips();
    refreshPaywall();
  }

  function setLang(lang) {
    state.lang = lang;
    try { localStorage.setItem("fal-lang", lang); } catch (e) {}
    applyLang();
  }

  /* ---------- types grid ---------- */

  function renderTypes() {
    var grid = document.getElementById("typesGrid");
    grid.innerHTML = "";
    D.types.forEach(function (type) {
      var b = el("button", "type");
      b.type = "button";
      b.innerHTML =
        '<span class="ico" aria-hidden="true">' + type.icon + "</span>" +
        '<span class="t">' + t(type.title[0]) + "</span>" +
        '<span class="d">' + t(type.title[1]) + "</span>";
      b.addEventListener("click", function () { openType(type.id); });
      grid.appendChild(b);
    });
  }

  /* ---------- reading panel ---------- */

  function openType(id) {
    state.type = id;
    track("rite", id);
    state.seedName = "";
    state.seedName2 = "";
    state.seedQ = "";
    state.signIndex = 0;
    state.birth = "";
    state.last = null;
    var type = D.types.filter(function (x) { return x.id === id; })[0];
    document.getElementById("rIcon").textContent = type.icon;
    document.getElementById("rTitle").textContent = t(type.title[0]);
    document.getElementById("rDesc").textContent = t(type.title[1]);
    renderForm();
    document.getElementById("result").innerHTML = "";
    document.getElementById("hint").textContent = "";
    var rsw = document.getElementById("resultShareWrap");
    if (rsw) rsw.hidden = true;
    var panel = document.getElementById("reading");
    panel.hidden = false;
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function field(labelText, inputEl, full) {
    var wrap = el("div", "field" + (full ? " full" : ""));
    var lab = el("label", null, labelText);
    var id = "f-" + Math.random().toString(36).slice(2, 8);
    inputEl.id = id;
    lab.setAttribute("for", id);
    wrap.appendChild(lab);
    wrap.appendChild(inputEl);
    return wrap;
  }

  function input(type, ph) {
    var i = document.createElement("input");
    i.type = type;
    if (ph) i.placeholder = ph;
    return i;
  }

  function renderForm() {
    var form = document.getElementById("rForm");
    form.innerHTML = "";
    var nameInput = input("text", t("namePh"));
    nameInput.value = state.seedName || "";
    nameInput.setAttribute("maxlength", "48");
    nameInput.name = "fal-name";
    form.appendChild(field(t("name"), nameInput));

    if (state.type === "match") {
      var second = input("text", t("name2Ph"));
      second.value = state.seedName2 || "";
      second.setAttribute("maxlength", "48");
      second.name = "fal-name2";
      form.appendChild(field(t("name2"), second, true));
    }

    if (state.type === "hafez" || state.type === "oracle") {
      var q = input("text", t("questionPh"));
      q.value = state.seedQ || "";
      q.setAttribute("maxlength", "120");
      q.name = "fal-q";
      form.appendChild(field(t("question"), q, true));
    } else if (state.type === "tarot" || state.type === "runes" || state.type === "coffee") {
      var q2 = input("text", t("questionPh"));
      q2.value = state.seedQ || "";
      q2.setAttribute("maxlength", "120");
      q2.name = "fal-q";
      form.appendChild(field(t("question"), q2, true));
    } else if (state.type === "zodiac") {
      var sel = document.createElement("select");
      sel.name = "fal-sign";
      D.zodiac.forEach(function (z, i) {
        var o = document.createElement("option");
        o.value = String(i);
        o.textContent = z[0] + " · " + z[1];
        sel.appendChild(o);
      });
      sel.value = String(state.signIndex || 0);
      form.appendChild(field(t("sign"), sel));
    } else if (state.type === "numbers") {
      var bd = input("date");
      bd.name = "fal-birth";
      bd.value = state.birth || "";
      form.appendChild(field(t("birthdate"), bd));
    }
  }

  function formValues() {
    var form = document.getElementById("rForm");
    function val(sel) {
      var n = form.querySelector(sel);
      return n ? n.value || "" : "";
    }
    return {
      name: val('[name="fal-name"]'),
      name2: val('[name="fal-name2"]'),
      question: val('[name="fal-q"]'),
      select: form.querySelector('[name="fal-sign"]'),
      date: form.querySelector('[name="fal-birth"]')
    };
  }

  /* ---------- readings ---------- */

  var romans = ["I", "II", "III"];

  function readingTarot(rng) {
    var deck = shuffle(rng, D.tarot).slice(0, 3);
    var wrap = el("div");
    var grid = el("div", "cards");
    var posKeys = ["past", "present", "future"];
    deck.forEach(function (c, i) {
      // data shape: [nameEn, nameFa, keywordFa, meaningEn, meaningFa, (dup), numeral]
      var name = state.lang === "fa" ? c[1] : c[0];
      var meaning = state.lang === "fa" ? c[4] : c[3];
      var keyword = state.lang === "fa" ? c[2] : "";
      var cell = el("div");
      cell.innerHTML =
        '<div class="pos">' + t(posKeys[i]) + "</div>" +
        '<div class="card3d"><div class="face">' +
        '<div class="num">' + (c[6] || romans[i]) + "</div>" +
        (keyword ? '<div class="kw">' + keyword + "</div>" : "") +
        '<div class="orn" aria-hidden="true">✧</div>' +
        '<div class="nm">' + name + "</div>" +
        '<div class="mn">' + meaning + "</div>" +
        "</div></div>";
      grid.appendChild(cell);
    });
    wrap.appendChild(grid);
    wrap.appendChild(seal("TAROT·" + hash(seedString())[0].toString(36).toUpperCase().slice(0, 6)));
    return wrap;
  }

  function readingHafez(rng) {
    var verse = pick(rng, D.hafez);
    var wrap = el("div");
    var box = el("div", "verse");
    box.innerHTML =
      '<div class="fa">' + verse[0] + "<br>" + verse[1] + "</div>" +
      '<div class="tr">' + verse[5] + "</div>";
    wrap.appendChild(box);
    var body = el("div", "reading-body");
    body.innerHTML = state.lang === "fa" ? "<p>" + verse[3] + "</p>" : "<p>" + verse[4] + "</p>";
    wrap.appendChild(body);
    wrap.appendChild(seal("HAFEZ·" + hash(seedString())[0].toString(36).toUpperCase().slice(0, 6)));
    return wrap;
  }

  var signs = ["♈", "♉", "♊", "♋", "♌", "♍", "♎", "♏", "♐", "♑", "♒", "♓"];

  function readingZodiac(rng, idx) {
    var z = D.zodiac[idx];
    var elementEn = z[2];
    var pool = D.byElement[elementEn][state.lang];
    var fa = state.lang === "fa";
    var wrap = el("div");
    var head = el("div", "bigsign");
    head.innerHTML =
      '<div class="sym">' + signs[idx] + "</div>" +
      "<div><h4>" + (fa ? z[1] : z[0]) + " · " + z[0] + "</h4>" +
      "<span>" + (fa ? z[4] : z[5]) + " · " + t("element") + ": " + (fa ? z[3] : elementEn) + "</span></div>";
    wrap.appendChild(head);
    var body = el("div", "reading-body");
    body.innerHTML = "<p>" + pick(rng, pool) + "</p>";
    wrap.appendChild(body);

    var colors = D.colors[state.lang];
    var row = el("div", "row");
    row.innerHTML =
      '<div class="cell"><div class="k">' + t("luckyNumber") + '</div><div class="v big">' + (1 + Math.floor(rng() * 99)) + "</div></div>" +
      '<div class="cell"><div class="k">' + t("luckyColor") + '</div><div class="v">' + pick(rng, colors) + "</div></div>" +
      '<div class="cell"><div class="k">' + t("element") + '</div><div class="v">' + (fa ? z[3] : elementEn) + "</div></div>";
    wrap.appendChild(row);

    var advice = el("div", "reading-body");
    advice.style.marginTop = "16px";
    advice.innerHTML = "<p><strong style=\"color:var(--gold)\">" + t("advice") + ":</strong> " + pick(rng, D.advice[state.lang]) + "</p>";
    wrap.appendChild(advice);
    wrap.appendChild(seal("SUN·" + dateKey()));
    return wrap;
  }

  function nameNumber(name) {
    // Chaldean-style letter values, folded to 1..9 (11/22/33 kept as master numbers)
    var map = { a:1,b:2,c:3,d:4,e:5,f:8,g:3,h:5,i:1,j:1,k:2,l:3,m:4,n:5,o:7,p:8,q:1,r:2,s:3,t:4,u:6,v:6,w:6,x:5,y:1,z:7 };
    var sum = 0;
    var clean = name.toLowerCase().replace(/[^a-zآ-ی]/g, "");
    for (var i = 0; i < clean.length; i++) {
      var ch = clean[i];
      if (map[ch]) sum += map[ch];
      else if (/[\u0600-\u06FF]/.test(ch)) sum += (ch.charCodeAt(0) % 9) + 1;
    }
    return reduce(sum);
  }

  function reduce(n) {
    while (n > 9 && n !== 11 && n !== 22 && n !== 33) {
      n = String(n).split("").reduce(function (a, b) { return a + Number(b); }, 0);
    }
    return n || 9;
  }

  function dateNumber(iso) {
    if (!iso) return null;
    var digits = iso.replace(/\D/g, "");
    var sum = digits.split("").reduce(function (a, b) { return a + Number(b); }, 0);
    return reduce(sum);
  }

  function readingNumbers(rng, name, birth) {
    var fromDate = dateNumber(birth);
    var fromName = nameNumber(name || "fal");
    var life = fromDate || fromName;
    // name + date together: bias the life path toward the sum, so both inputs matter
    if (fromDate) life = reduce(fromDate + fromName);
    var pack = D.numbers[state.lang];
    var meaning = pack[life] || pack[((life - 1) % 9) + 1];
    var wrap = el("div");
    var row = el("div", "row");
    row.innerHTML =
      '<div class="cell"><div class="k">' + t("lifePath") + '</div><div class="v big">' + life + "</div></div>" +
      '<div class="cell"><div class="k">' + t("name") + '</div><div class="v">' + fromName + "</div></div>" +
      '<div class="cell"><div class="k">' + t("luckyNumber") + '</div><div class="v">' + (1 + Math.floor(rng() * 99)) + "</div></div>";
    wrap.appendChild(row);
    var body = el("div", "reading-body");
    body.style.marginTop = "16px";
    body.innerHTML = "<p>" + meaning + "</p>";
    wrap.appendChild(body);
    var advice = el("div", "reading-body");
    advice.innerHTML = "<p><strong style=\"color:var(--gold)\">" + t("advice") + ":</strong> " + pick(rng, D.advice[state.lang]) + "</p>";
    wrap.appendChild(advice);
    wrap.appendChild(seal("NUM·" + life + "·" + dateKey()));
    return wrap;
  }

  var runeGlyphs = ["ᚠ","ᚢ","ᚦ","ᚨ","ᚱ","ᚲ","ᚷ","ᚹ","ᚺ","ᚾ","ᛁ","ᛃ","ᛇ","ᛈ","ᛉ","ᛊ","ᛏ","ᛒ","ᛖ","ᛗ","ᛚ","ᛜ","ᛞ","ᛟ"];

  function readingRunes(rng) {
    var idx = Math.floor(rng() * D.runes.length);
    var r = D.runes[idx];
    var fa = state.lang === "fa";
    var wrap = el("div");
    var box = el("div", "rune");
    box.innerHTML =
      '<div class="stone">' + runeGlyphs[idx] + "</div>" +
      '<div class="rn">' + r[0].toUpperCase() + " · " + r[1] + "</div>";
    wrap.appendChild(box);
    var body = el("div", "reading-body");
    body.style.textAlign = "center";
    body.innerHTML = (fa ? "<p style=\"color:var(--gold-soft);font-weight:700\">" + r[2] + "</p>" : "") +
      "<p>" + (fa ? r[4] : r[3]) + "</p>";
    wrap.appendChild(body);
    wrap.appendChild(seal("RUNE·" + r[0].toUpperCase()));
    return wrap;
  }

  var coffeeGlyphs = ["🕊️", "🛤️", "🐟", "❤️", "🐍", "🪜", "🗝️", "🌙", "👁️", "🌳", "🌹", "💍", "⛵", "⛰️", "🕯️", "✂️"];

  function readingCoffee(rng) {
    var idx = Math.floor(rng() * D.coffee.length);
    var c = D.coffee[idx];
    var fa = state.lang === "fa";
    var seatKey = ["seatBottom", "seatWall", "seatRim", "seatHandle"][c[4] || 0];
    var wrap = el("div");
    var box = el("div", "cup-wrap");
    box.innerHTML =
      '<div class="cup" aria-hidden="true"><span class="gr">' + (coffeeGlyphs[idx] || "✧") + "</span></div>" +
      '<div class="cup-name">' + (fa ? c[1] : c[0]) + (fa ? " · " + c[0] : " · " + c[1]) + "</div>" +
      '<div class="cup-seat">' + t("seat") + ": " + t(seatKey) + "</div>";
    wrap.appendChild(box);
    var body = el("div", "reading-body");
    body.style.textAlign = "center";
    body.innerHTML = "<p>" + (fa ? c[2] : c[3]) + "</p>";
    wrap.appendChild(body);
    var advice = el("div", "reading-body");
    advice.style.textAlign = "center";
    advice.innerHTML = "<p style=\"color:var(--muted)\"><strong style=\"color:var(--gold)\">" + t("advice") + ":</strong> " + pick(rng, D.advice[state.lang]) + "</p>";
    wrap.appendChild(advice);
    wrap.appendChild(seal("COFFEE·" + hash(seedString())[0].toString(36).toUpperCase().slice(0, 6)));
    return wrap;
  }

  function readingMatch(rng) {
    var a = (state.seedName || "").trim();
    var b = (state.seedName2 || "").trim();
    var score = 42 + Math.floor(rng() * 55);
    var level = score >= 85 ? 1 : score >= 70 ? 2 : score >= 55 ? 3 : 4;
    var pack = S[state.lang];
    var wrap = el("div");
    var box = el("div", "match");
    box.innerHTML =
      '<div class="match-pair"><span>' + esc(a) + '</span><i>✦</i><span>' + esc(b) + "</span></div>" +
      '<div class="match-num">' + num(score) + "<span>" + (state.lang === "fa" ? "٪" : "%") + "</span></div>" +
      '<div class="match-level">' + t("matchLevel" + level) + "</div>" +
      '<div class="match-bar"><i style="width:' + score + '%"></i></div>';
    wrap.appendChild(box);
    var lines = el("div", "match-lines");
    lines.innerHTML =
      "<p><strong>" + t("matchStrong") + ":</strong> " + pick(rng, pack.matchStrength) + "</p>" +
      "<p><strong>" + t("matchChallenge") + ":</strong> " + pick(rng, pack.matchChallengeList) + "</p>" +
      "<p><strong>" + t("advice") + ":</strong> " + pick(rng, pack.matchAdvice) + "</p>";
    wrap.appendChild(lines);
    wrap.appendChild(el("p", "match-note", t("matchNote")));
    wrap.appendChild(seal("PAIR·" + score + "·" + hash(seedString())[0].toString(36).toUpperCase().slice(0, 4)));
    return wrap;
  }

  function readingOracle(rng) {
    var r = rng();
    var key = r < 0.42 ? "yes" : r < 0.72 ? "no" : "maybe";
    var word = t(key === "yes" ? "oracleYes" : key === "no" ? "oracleNo" : "oracleMaybe");
    var line = pick(rng, D.oracle[state.lang][key]);
    var wrap = el("div");
    var box = el("div", "oracle-answer");
    box.innerHTML = '<div class="word ' + key + '">' + word + "</div>" +
      '<p class="say">' + line + "</p>";
    wrap.appendChild(box);
    var advice = el("div", "reading-body");
    advice.style.marginTop = "14px";
    advice.style.textAlign = "center";
    advice.innerHTML = "<p style=\"color:var(--muted)\"><strong style=\"color:var(--gold)\">" + t("advice") + ":</strong> " + pick(rng, D.advice[state.lang]) + "</p>";
    wrap.appendChild(advice);
    wrap.appendChild(seal("ORACLE·" + hash(seedString())[0].toString(36).toUpperCase().slice(0, 6)));
    return wrap;
  }

  /* ---------- render + events ---------- */

  /* Build the current reading again from the saved seed inputs.
     Used on a language switch so the whole result is in one language. */
  function buildReading(scroll) {
    var rng = rngFrom(seedString());
    var node;

    if (state.type === "tarot") node = readingTarot(rng);
    else if (state.type === "hafez") node = readingHafez(rng);
    else if (state.type === "zodiac") node = readingZodiac(rng, state.signIndex || 0);
    else if (state.type === "numbers") node = readingNumbers(rng, state.seedName, state.birth);
    else if (state.type === "runes") node = readingRunes(rng);
    else if (state.type === "coffee") node = readingCoffee(rng);
    else if (state.type === "match") node = readingMatch(rng);
    else node = readingOracle(rng);

    state.last = true;
    var out = document.getElementById("result");
    out.innerHTML = "";
    out.appendChild(node);
    var rsw2 = document.getElementById("resultShareWrap");
    if (rsw2) rsw2.hidden = false;
    if (scroll) out.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function reveal(e) {
    if (e) e.preventDefault();
    var v = formValues();
    var name = (v.name || "").trim();
    if (!name) {
      var hint = document.getElementById("hint");
      hint.textContent = t("emptyName");
      var form = document.getElementById("rForm");
      form.classList.remove("shake");
      void form.offsetWidth;
      form.classList.add("shake");
      return;
    }
    if (state.type === "match" && !(v.name2 || "").trim()) {
      var hint2 = document.getElementById("hint");
      hint2.textContent = t("emptyName2");
      var form2 = document.getElementById("rForm");
      form2.classList.remove("shake");
      void form2.offsetWidth;
      form2.classList.add("shake");
      return;
    }

    document.getElementById("hint").textContent = "";
    state.seedName = name;
    state.seedName2 = (v.name2 || "").trim();
    state.seedQ = (v.question || "").trim();
    if (v.select) state.signIndex = Number(v.select.value) || 0;
    if (v.date) state.birth = v.date.value || "";

    /* The server decides if this reading is allowed. */
    var key = seedString();
    var btn = document.getElementById("revealBtn");
    if (btn) btn.disabled = true;
    mayRead(key).then(function (ok) {
      if (btn) btn.disabled = false;
      if (!ok) {
        openPaywall(true);
        return;
      }
      buildReading(true);
      bumpUse(key);
      track("reading", state.type);

      var type = D.types.filter(function (x) { return x.id === state.type; })[0] || {};
      var faDate = new Intl.DateTimeFormat("fa-IR", { day: "numeric", month: "long", year: "numeric" }).format(new Date());
      var enDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date());
      addHistory({
        g: type.icon || "✦",
        tf: S.fa[type.title[0]] || "",
        te: S.en[type.title[0]] || "",
        df: faDate,
        de: enDate
      });
    });
  }

  /* ---------- story image (1080×1920 PNG, all in the page) ---------- */

  var SITE_HOST = "fal-night-oracle-vdyp21.freebuff.site";
  var storyData = "";

  /* Short invite code, one per device. It travels in every shared link. */
  var CODE_CHARS = "ACDEFGHJKLMNPQRTUVWXY23456789";

  function inviteCode() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem("fal-ref") || "null"); } catch (e) { saved = null; }
    if (typeof saved === "string" && /^[A-Z0-9]{6}$/.test(saved)) return saved;
    var made = "";
    try {
      var buf = new Uint8Array(6);
      window.crypto.getRandomValues(buf);
      for (var i = 0; i < 6; i++) made += CODE_CHARS[buf[i] % CODE_CHARS.length];
    } catch (e) {
      made = "";
      for (var j = 0; j < 6; j++) made += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    store("fal-ref", made);
    return made;
  }

  function shareUrl() {
    return location.origin + "/?ref=" + inviteCode();
  }

  /* Text of the current result, one piece per element. */
  function resultParts() {
    var node = document.getElementById("result");
    var parts = [];
    (function walk(n) {
      if (n.nodeType === 3) {
        var s = (n.nodeValue || "").replace(/\s+/g, " ").trim();
        if (s.length > 1) parts.push(s);
      } else if (n.nodeType === 1) {
        for (var i = 0; i < n.childNodes.length; i++) walk(n.childNodes[i]);
      }
    })(node);
    return parts;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrapCanvas(ctx, text, maxWidth) {
    var words = String(text).split(" ");
    var lines = [];
    var line = "";
    for (var i = 0; i < words.length; i++) {
      var probe = line ? line + " " + words[i] : words[i];
      if (line && ctx.measureText(probe).width > maxWidth) {
        lines.push(line);
        line = words[i];
      } else line = probe;
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawSpaced(ctx, text, cx, y, gap) {
    var i, w = 0;
    for (i = 0; i < text.length; i++) w += ctx.measureText(text[i]).width + (i ? gap : 0);
    var x0 = cx - w / 2;
    ctx.textAlign = "left";
    for (i = 0; i < text.length; i++) {
      var cw = ctx.measureText(text[i]).width;
      ctx.fillText(text[i], x0, y);
      x0 += cw + gap;
    }
    ctx.textAlign = "center";
  }

  function fitFont(ctx, text, weight, size, maxWidth, family) {
    var s = size;
    while (s > 26) {
      ctx.font = weight + " " + s + "px " + family;
      if (ctx.measureText(text).width <= maxWidth) break;
      s -= 4;
    }
    return s;
  }

  function drawStoryCard() {
    var W = 1080, H = 1920;
    var c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    var x = c.getContext("2d");
    var fa = state.lang === "fa";
    var fam = fa ? 'Tahoma, "Segoe UI", Arial, sans-serif' : 'Georgia, "Times New Roman", serif';
    var type = D.types.filter(function (v) { return v.id === state.type; })[0] || D.types[0];

    x.direction = fa ? "rtl" : "ltr";
    x.textAlign = "center";

    var bg = x.createRadialGradient(W * 0.5, H * 0.3, 40, W * 0.5, H * 0.55, H * 0.8);
    bg.addColorStop(0, "#2a1e58");
    bg.addColorStop(0.45, "#120c2b");
    bg.addColorStop(1, "#05040d");
    x.fillStyle = bg;
    x.fillRect(0, 0, W, H);

    var rng = rngFrom(seedString("story"));
    for (var i = 0; i < 170; i++) {
      var sx = rng() * W, sy = rng() * H, r = rng() * 1.8 + 0.7;
      x.globalAlpha = 0.15 + rng() * 0.5;
      x.fillStyle = rng() > 0.8 ? "#f9ecc4" : "#cfc6ff";
      x.beginPath();
      x.arc(sx, sy, r, 0, Math.PI * 2);
      x.fill();
    }
    x.globalAlpha = 1;

    var glow = x.createRadialGradient(W / 2, 470, 20, W / 2, 470, 320);
    glow.addColorStop(0, "rgba(233,198,107,.26)");
    glow.addColorStop(1, "rgba(233,198,107,0)");
    x.fillStyle = glow;
    x.fillRect(0, 150, W, 640);

    x.strokeStyle = "rgba(233,198,107,.55)";
    x.lineWidth = 5;
    roundRect(x, 46, 46, W - 92, H - 92, 46);
    x.stroke();
    x.strokeStyle = "rgba(233,198,107,.22)";
    x.lineWidth = 2;
    roundRect(x, 70, 70, W - 140, H - 140, 34);
    x.stroke();

    x.fillStyle = "#e9c66b";
    x.font = "700 46px " + fam;
    x.fillText("✦ FĀL ✦", W / 2, 186);

    x.fillStyle = "rgba(249,236,196,.66)";
    x.font = "400 34px " + fam;
    x.fillText(fa ? "اوراکل شب" : "Night Oracle", W / 2, 242);

    x.font = '190px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
    x.fillText(type.icon || "✦", W / 2, 570);

    var title = t(type.title[0]);
    x.fillStyle = "#f9ecc4";
    fitFont(x, title, "700", 78, 860, fam);
    x.fillText(title, W / 2, 700);

    x.strokeStyle = "rgba(233,198,107,.45)";
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(W / 2 - 160, 764);
    x.lineTo(W / 2 + 160, 764);
    x.stroke();

    x.fillStyle = "rgba(233,198,107,.9)";
    x.font = "400 38px " + fam;
    x.fillText(t("shareImgFor"), W / 2, 848);

    var name = (state.seedName || "").trim() || (fa ? "تو" : "You");
    if (state.type === "match" && (state.seedName2 || "").trim()) {
      name = name + " ✦ " + state.seedName2.trim();
    }
    x.fillStyle = "#ffffff";
    fitFont(x, name, "700", 92, 840, fam);
    x.fillText(name, W / 2, 958);

    x.fillStyle = "rgba(255,255,255,.82)";
    x.font = "400 40px " + fam;
    var picked = resultParts().filter(function (s) { return s !== name; }).slice(0, 3);
    var y = 1070;
    for (var k = 0; k < picked.length && y < 1330; k++) {
      var lines = wrapCanvas(x, picked[k], 820).slice(0, 3);
      for (var m = 0; m < lines.length && y < 1360; m++) {
        x.fillText(lines[m], W / 2, y);
        y += 58;
      }
      y += 22;
    }

    /* Invite block: the site link and the sender's short code, both on the image. */
    var code = inviteCode();
    var link = SITE_HOST + "/?ref=" + code;

    x.strokeStyle = "rgba(233,198,107,.3)";
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(W / 2 - 300, 1440);
    x.lineTo(W / 2 + 300, 1440);
    x.stroke();

    x.direction = fa ? "rtl" : "ltr";
    x.fillStyle = "rgba(249,236,196,.7)";
    x.font = "400 32px " + fam;
    x.fillText(t("inviteCode"), W / 2, 1498);

    x.direction = "ltr";
    x.fillStyle = "#e9c66b";
    fitFont(x, code, "700", 86, 560, fam);
    drawSpaced(x, code, W / 2, 1594, 20);

    x.fillStyle = "rgba(255,255,255,.86)";
    fitFont(x, link, "400", 30, 880, fam);
    x.fillText(link, W / 2, 1660);

    x.fillStyle = "rgba(249,236,196,.6)";
    x.font = "400 27px " + fam;
    x.fillText(prettyDate(), W / 2, 1722);

    x.direction = fa ? "rtl" : "ltr";
    x.fillStyle = "rgba(255,255,255,.55)";
    x.font = "400 28px " + fam;
    x.fillText(fa ? "سه فال رایگان، هر روز" : "Three free readings, every day", W / 2, 1786);

    return c.toDataURL("image/png");
  }

  function openStory() {
    if (!state.type || !state.last) return;
    try {
      storyData = drawStoryCard();
    } catch (e) {
      return;
    }
    var img = document.getElementById("storyImg");
    img.src = storyData;
    img.alt = t("shareImgTitle");
    var save = document.getElementById("storySave");
    save.href = storyData;
    save.setAttribute("download", "fal-story-" + dateKey() + ".png");
    var share = document.getElementById("storyShare");
    if (share) share.hidden = !(navigator.canShare && typeof File === "function");
    document.getElementById("imgModal").hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeStory() {
    var modal = document.getElementById("imgModal");
    if (modal) modal.hidden = true;
    var pay = document.getElementById("paywall");
    if (!pay || pay.hidden) document.body.style.overflow = "";
  }

  function init() {
    try {
      var saved = localStorage.getItem("fal-lang");
      if (saved === "en" || saved === "fa") state.lang = saved;
    } catch (e) {}

    makeStars();
    buildRing();
    applyLang();
    refreshPlan();

    /* Arriving from someone's shared link: keep who invited this visitor. */
    var rf = /[?&]ref=([A-Za-z0-9]{4,12})/.exec(location.search);
    if (rf) {
      var byCode = rf[1].toUpperCase();
      if (byCode !== inviteCode()) store("fal-ref-by", byCode);
    }

    /* A static ritual page can open its rite: /?rite=hafez */
    var rm = /[?&]rite=([a-z]+)/.exec(location.search);
    if (rm) {
      var wanted = D.types.filter(function (x) { return x.id === rm[1]; })[0];
      if (wanted) openType(wanted.id);
    }

    document.getElementById("langBtn").addEventListener("click", function () {
      setLang(state.lang === "fa" ? "en" : "fa");
    });

    /* card of the day */
    document.getElementById("dailyCard").addEventListener("click", function () {
      state.dailyOpen = true;
      renderDaily(true);
    });

    /* plan + paywall */
    document.getElementById("proBtn").addEventListener("click", function () {
      if (isPro()) document.getElementById("pro").scrollIntoView({ behavior: "smooth", block: "start" });
      else openPaywall(false);
    });
    var qChip = document.getElementById("quotaChip");
    if (qChip) qChip.addEventListener("click", function () {
      if (isPro()) document.getElementById("pro").scrollIntoView({ behavior: "smooth", block: "start" });
      else openPaywall(false);
    });
    document.getElementById("buyBtn").addEventListener("click", function () { openPaywall(false); });
    document.getElementById("payBuy").addEventListener("click", showCrypto);
    document.getElementById("payCard").addEventListener("click", showCard);
    document.getElementById("payCopy").addEventListener("click", function () {
      copyText(PAY.wallet).then(function () { setStatus(t("payCopied"), "ok"); });
    });

    /* Telegram support + share */
    var support = document.getElementById("proSupport");
    if (support) support.href = tgPlainLink();
    var shareBtn = document.getElementById("shareBtn");
    if (shareBtn) shareBtn.addEventListener("click", function () {
      var url = shareUrl();
      var text = t("proTitle") + " — " + t("proSub") + " " + url;
      if (navigator.share) {
        navigator.share({ title: t("proTitle"), text: text, url: url }).catch(function () {});
      } else {
        copyText(url).then(function () { shareBtn.textContent = t("shareOk"); });
      }
    });

    var resultShare = document.getElementById("resultShare");
    if (resultShare) resultShare.addEventListener("click", function () {
      var url = shareUrl();
      var text = t("proTitle") + " — " + t("proSub") + " " + url;
      if (navigator.share) {
        navigator.share({ title: t("proTitle"), text: text, url: url }).catch(function () {});
      } else {
        copyText(url).then(function () { resultShare.textContent = t("shareOk"); });
      }
    });

    var shareImgBtn = document.getElementById("resultShareImg");
    if (shareImgBtn) shareImgBtn.addEventListener("click", openStory);
    var storyShare = document.getElementById("storyShare");
    if (storyShare) storyShare.addEventListener("click", function () {
      if (!storyData) return;
      fetch(storyData).then(function (r) { return r.blob(); }).then(function (b) {
        var file = new File([b], "fal-story.png", { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          return navigator.share({ files: [file], text: shareUrl() });
        }
        copyText(shareUrl());
      }).catch(function () {});
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-closeimg]"), function (n) {
      n.addEventListener("click", closeStory);
    });

    var codeBtn = document.getElementById("codeApply");
    if (codeBtn) codeBtn.addEventListener("click", function () {
      var input = document.getElementById("codeInput");
      var st = document.getElementById("codeStatus");
      var code = (input.value || "").trim();
      st.hidden = false;
      if (!code) {
        st.className = "status err";
        st.textContent = t("codeEmpty");
        return;
      }
      st.className = "status";
      st.textContent = t("codeChecking");
      codeBtn.disabled = true;
      redeemCode(code).then(function () {
        st.className = "status ok";
        st.textContent = t("codeOk");
        input.value = "";
        setTimeout(function () { closePaywall(); }, 900);
      }).catch(function (err) {
        var m = err && err.message;
        st.className = "status err";
        st.textContent = m === "used" ? t("codeUsed") : m === "bad" ? t("codeBad") : t("codeNet");
      }).then(function () { codeBtn.disabled = false; });
    });

    var verifyBtn = document.getElementById("verifyTx");
    if (verifyBtn) verifyBtn.addEventListener("click", function () {
      var input = document.getElementById("txInput");
      var status = document.getElementById("verifyStatus");
      var hash = (input.value || "").trim();
      status.hidden = false;
      status.className = "cr-verify-status";
      status.textContent = t("payVerifying");
      verifyBtn.disabled = true;
      verifyPayment(hash).then(function () {
        status.className = "cr-verify-status ok";
        status.textContent = t("payVerified");
        renderPro();
        renderHistory();
        setTimeout(function () { closePaywall(); }, 900);
      }).catch(function (e) {
        status.className = "cr-verify-status err";
        if (e && e.message === "used") status.textContent = t("payTxUsed");
        else if (e && e.message === "notfound") status.textContent = t("payTxNotFound");
        else if (e && e.message === "invalid") status.textContent = t("payTxInvalid");
        else status.textContent = t("payTxNetErr");
      }).finally(function () { verifyBtn.disabled = false; });
    });

    Array.prototype.forEach.call(document.querySelectorAll("[data-close]"), function (n) {
      n.addEventListener("click", closePaywall);
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") {
        closePaywall();
        closeStory();
      }
    });

    /* history */
    document.getElementById("historyClear").addEventListener("click", function () {
      store("fal-hist", null);
      renderHistory();
    });

    /* tabs + app bar */
    var tabs = document.querySelectorAll(".tabbar a");
    Array.prototype.forEach.call(tabs, function (a) {
      a.addEventListener("click", function () {
        Array.prototype.forEach.call(tabs, function (b) { b.classList.remove("active"); });
        a.classList.add("active");
      });
    });
    var appbar = document.getElementById("appbar");
    window.addEventListener("scroll", function () {
      appbar.classList.toggle("scrolled", window.scrollY > 8);
    }, { passive: true });

    document.getElementById("rForm").addEventListener("submit", reveal);
    document.getElementById("revealBtn").addEventListener("click", function (ev) {
      ev.preventDefault();
      reveal(ev);
    });

    document.getElementById("closeBtn").addEventListener("click", function () {
      document.getElementById("reading").hidden = true;
      state.type = null;
      state.last = null;
      document.getElementById("reading").scrollIntoView({ behavior: "smooth", block: "nearest" });
    });

    // PWA install button
    var installBtn = document.getElementById("installBtn");
    if (window.matchMedia("(display-mode: standalone)").matches) installBtn.hidden = true;
    window.addEventListener("beforeinstallprompt", function (ev) {
      ev.preventDefault();
      installBtn.hidden = false;
      installBtn.addEventListener("click", function () {
        installBtn.hidden = true;
        ev.prompt();
      });
    });
    window.addEventListener("appinstalled", function () { installBtn.hidden = true; });

    if ("serviceWorker" in navigator) {
      window.addEventListener("load", function () {
        navigator.serviceWorker.register("sw.js").catch(function () {});
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
