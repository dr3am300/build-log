/* Build Log for iPhone and iPad. Syncs with the Mac app through your GitHub repos. */
{
"use strict";
const B = window.BL;
const VERSION = "1.0";
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const C = { cyan: "#38E1FF", mid: "#1B8FA8", dim: "#0D3A47", green: "#3DF5A6", amber: "#FFC857", red: "#FF4D6D",
  purple: "#B794FF", grey: "#7A8FA0", muted: "#5E95A6", ink: "#D6F7FF", track: "#0B1E2A" };
const TYPE_COLOR = { Class: C.purple, Project: C.green, Other: C.grey };

// ---------- saved on this device ----------
const LS = {
  get(k, d) { try { const v = localStorage.getItem("bl." + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("bl." + k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } },
  del(k) { try { localStorage.removeItem("bl." + k); } catch (e) { /* ignore */ } },
};
const cfg = Object.assign({ owner: "", token: "", dataRepo: "build-log-data", pubRepo: "build-log", autolock: 10, lastSync: 0 }, LS.get("cfg", {}));
const saveCfg = () => LS.set("cfg", cfg);

const S = {
  base: B.normalizeData(LS.get("base", B.emptyData())),
  profile: LS.get("profile", {}),
  pubDigest: LS.get("pubDigest", ""),
  pendingMsg: LS.get("pendingMsg", ""),
  wiz: LS.get("draft", null),
  view: { name: "home", args: {} },
  syncing: false, again: false, status: "ok", locked: false, lastAct: Date.now(), hiddenAt: 0,
};
const store = new B.Store(LS.get("data", B.emptyData()), (msg) => {
  LS.set("data", store.data);
  S.pendingMsg = msg || S.pendingMsg || "Update build log";
  LS.set("pendingMsg", S.pendingMsg);
  setDot("pending");
  queueSync(1200);
});

// ---------- GitHub ----------
const GH = {
  async call(path, opts = {}) {
    const r = await fetch((window.BL_API || "https://api.github.com") + path, Object.assign({ cache: "no-store" }, opts, {
      headers: Object.assign({ Accept: "application/vnd.github+json", Authorization: "Bearer " + cfg.token,
        "X-GitHub-Api-Version": "2022-11-28" }, opts.headers || {}) }));
    if (!r.ok) { const e = new Error("GitHub " + r.status); e.status = r.status; try { e.body = await r.json(); } catch (x) { /* no body */ } throw e; }
    return r.status === 204 ? null : r.json();
  },
  enc(text) { const b = new TextEncoder().encode(text); let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); },
  dec(b64) { const s = atob(b64.replace(/\s/g, "")); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return new TextDecoder().decode(b); },
  async get(repo, path) {
    try {
      const j = await GH.call(`/repos/${cfg.owner}/${repo}/contents/${path}?t=${Date.now()}`);
      let content = j.content;
      if (!content && j.size > 0) content = (await GH.call(`/repos/${cfg.owner}/${repo}/git/blobs/${j.sha}`)).content;
      return { sha: j.sha, text: GH.dec(content || "") };
    } catch (e) { if (e.status === 404) return null; throw e; }
  },
  async put(repo, path, text, sha, message) {
    const body = { message, content: GH.enc(text) };
    if (sha) body.sha = sha;
    const j = await GH.call(`/repos/${cfg.owner}/${repo}/contents/${path}`, { method: "PUT", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
    return j.content.sha;
  },
  async listRoot(repo) {
    const j = await GH.call(`/repos/${cfg.owner}/${repo}/contents?t=${Date.now()}`);
    const out = {}; for (const f of j) out[f.name] = f.sha; return out;
  },
  async blobSha(text) {
    const body = new TextEncoder().encode(text);
    const head = new TextEncoder().encode(`blob ${body.length}\0`);
    const all = new Uint8Array(head.length + body.length); all.set(head); all.set(body, head.length);
    const h = await crypto.subtle.digest("SHA-1", all);
    return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("");
  },
};

// ---------- sync ----------
let syncTimer = null;
function queueSync(ms) { clearTimeout(syncTimer); syncTimer = setTimeout(() => sync(), ms); }
function setDot(st) { S.status = st; const d = $("#syncdot"); if (d) d.className = st; }
const isConflict = (e) => e && (e.status === 409 || e.status === 422);

async function sync(opts = {}) {
  if (!cfg.token) return;
  if (S.syncing) { S.again = true; return; }
  if (!navigator.onLine) { setDot(S.pendingMsg ? "pending" : "err"); return; }
  S.syncing = true; setDot("busy");
  const snap = B.clone(store.data);
  const msg = (S.pendingMsg || "Update build log") + " (phone)";
  try {
    let merged = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const remote = await GH.get(cfg.dataRepo, "data.json");
      let rdata = B.emptyData();
      if (remote) { try { rdata = B.normalizeData(JSON.parse(remote.text)); } catch (e) { throw new Error("data.json on GitHub can't be read"); } }
      merged = B.mergeData(S.base, snap, rdata);
      if (remote && B.eq(merged, rdata)) break;
      try { await GH.put(cfg.dataRepo, "data.json", JSON.stringify(merged, null, 2), remote && remote.sha, msg); break; }
      catch (e) { if (!isConflict(e) || attempt === 4) throw e; await new Promise((r) => setTimeout(r, 600 + attempt * 400)); }
    }
    S.base = merged; LS.set("base", merged);
    const before = store.data;
    const now = B.mergeData(snap, before, merged);
    const changedHere = !B.eq(now, before);
    store.data = now; LS.set("data", now);
    if (B.eq(now, merged)) { S.pendingMsg = ""; LS.set("pendingMsg", ""); } else S.again = true;
    await syncProfile();
    await publishPages(merged, msg);
    cfg.lastSync = Date.now(); saveCfg();
    setDot(S.again ? "pending" : "ok");
    if (changedHere) { refreshIfSafe(); toast("Updated with changes from your other devices", C.green); }
    else if (opts.loud) toast("✓ Synced with GitHub", C.green);
  } catch (e) {
    console.error(e);
    setDot("err");
    const st = e.status;
    S.lastError = st === 401 ? "GitHub didn't accept the token. Make a new one in Settings." :
      st === 404 ? `Can't see ${cfg.owner}/${cfg.dataRepo}. Check the token includes it.` :
      st === 403 ? "The token can't write to the repo. It needs Contents: Read and write." :
      !navigator.onLine ? "Offline. Your changes are saved here and go up when you're back online." :
      "Couldn't reach GitHub. Your changes are saved here and will go up next time.";
    if (opts.loud || st === 401 || st === 403) toast(S.lastError, C.red);
  } finally {
    S.syncing = false;
    if (S.again) { S.again = false; queueSync(800); }
    if (S.view.name === "settings") render();
  }
}

async function syncProfile() {
  const remote = await GH.get(cfg.dataRepo, "profile.json");
  let rp = {};
  if (remote) { try { rp = JSON.parse(remote.text); } catch (e) { rp = {}; } }
  const merged = B.mergeProfile(S.profile, rp);
  if (!B.eq(merged, S.profile)) { S.profile = merged; LS.set("profile", merged); }
  if (merged.code_hash && !B.eq(merged, rp)) {
    try { await GH.put(cfg.dataRepo, "profile.json", JSON.stringify(merged, null, 2), remote && remote.sha, "Update access code (phone)"); }
    catch (e) { if (!isConflict(e)) throw e; }
  }
}

async function publishPages(data, msg) {
  const files = new B.Store(B.clone(data)).publicFiles();
  const digest = await GH.blobSha(Object.keys(files).map((k) => k + "\n" + files[k]).join("\u0000"));
  if (digest === S.pubDigest) return;
  const shas = await GH.listRoot(cfg.pubRepo);
  for (const name of Object.keys(files)) {
    const want = await GH.blobSha(files[name]);
    if (shas[name] === want) continue;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { await GH.put(cfg.pubRepo, name, files[name], shas[name], msg); break; }
      catch (e) {
        if (!isConflict(e) || attempt === 2) throw e;
        const cur = await GH.get(cfg.pubRepo, name);
        shas[name] = cur && cur.sha;
      }
    }
  }
  S.pubDigest = digest; LS.set("pubDigest", digest);
}

// ---------- access code ----------
const hex2b = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
const b2hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function hashCode(code, saltHex) {
  const salt = saltHex ? hex2b(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 200000, hash: "SHA-256" }, key, 256);
  return [b2hex(salt), b2hex(bits)];
}
async function checkCode(code) {
  if (!S.profile.code_hash) return false;
  const [, d] = await hashCode(code, S.profile.code_salt);
  return d === S.profile.code_hash;
}

// ---------- little helpers ----------
let toastT = null;
function toast(text, col) {
  const t = $("#toast"); if (!t) return;
  t.textContent = text ? "> " + text : ""; t.style.color = col || C.muted;
  t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 6000);
}
const ACT = {};
let actN = 0;
function on(fn) { const k = "a" + (++actN); ACT[k] = fn; return k; }
document.addEventListener("click", (ev) => {
  const el = ev.target.closest("[data-a]"); if (!el) return;
  const fn = ACT[el.dataset.a]; if (fn) { ev.preventDefault(); fn(el, ev); }
});
document.addEventListener("change", (ev) => { const el = ev.target.closest("[data-c]"); if (el && ACT[el.dataset.c]) ACT[el.dataset.c](el, ev); });
document.addEventListener("input", (ev) => { const el = ev.target.closest("[data-i]"); if (el && ACT[el.dataset.i]) ACT[el.dataset.i](el, ev); });
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Enter") return;
  const el = ev.target.closest("[data-enter]"); if (el && ACT[el.dataset.enter]) { ev.preventDefault(); ACT[el.dataset.enter](el, ev); }
});
function confirmBtn(el, label, fn) {       // first tap arms the button, second tap does it
  if (el.dataset.armed) return fn();
  el.dataset.armed = "1"; el.textContent = label; el.classList.add("red");
  setTimeout(() => { if (el.isConnected) { delete el.dataset.armed; el.textContent = el.dataset.orig || el.textContent; el.classList.remove("red"); } }, 4000);
}
const bar = (frac, col) => `<div class="bar" style="--c:${col}"><i data-w="${Math.round((frac || 0) * 1000) / 10}"></i></div>`;
function animateBars(root) { requestAnimationFrame(() => setTimeout(() => root.querySelectorAll(".bar i[data-w]").forEach((i) => { i.style.width = i.dataset.w + "%"; }), 60)); }
function countUp(root) {
  root.querySelectorAll("[data-count]").forEach((el) => {
    const target = parseFloat(el.dataset.count); const t0 = performance.now();
    const isInt = Number.isInteger(target);
    const step = (t) => { const k = Math.min((t - t0) / 900, 1); const v = target * (1 - Math.pow(1 - k, 3));
      el.textContent = isInt ? Math.round(v) : B.fmtG(Math.round(v * 10) / 10); if (k < 1) requestAnimationFrame(step); else el.textContent = isInt ? target : B.fmtG(target); };
    requestAnimationFrame(step);
  });
}
function orow(o, i) {
  return `<div class="orow" style="--c:${o.color};--rc:${o.rcol || C.muted};--i:${i || 0}" ${o.open ? `data-a="${on(o.open)}"` : ""}>
    <div class="edge"></div><div class="mid"><div class="top"><b>${esc(o.title)}</b><span>${esc(o.right || "")}</span></div>
    ${o.frac !== null && o.frac !== undefined ? bar(o.frac, o.color) : ""}${o.sub ? `<div class="sub">${esc(o.sub)}</div>` : ""}</div>
    ${o.action ? `<button class="act" data-a="${on(o.action[1])}">${o.action[0]}</button>` : ""}</div>`;
}
const sec = (t, col) => `<div class="sec" style="color:${col || C.cyan}">// ${esc(t)}</div>`;
const plural = (n, w, p) => `${n} ${n === 1 ? w : (p || w + "s")}`;
const hoursOf = (logs) => store.hours(logs);
const dateLabel = (iso) => { const d = B.parseISO(iso); return `${B.monDay(d)}, ${B.time12(d)}`; };
function checkRow(text, checked, fn, opt = {}) {
  return `<label class="chk ${opt.cls || ""}" style="--c:${opt.color || C.cyan}"><input type="checkbox" ${checked ? "checked" : ""} ${opt.disabled ? "disabled" : ""} data-c="${on(fn)}"><span class="t">${esc(text)}</span>${opt.right ? `<span class="r" style="${opt.rcol ? "color:" + opt.rcol : ""}">${esc(opt.right)}</span>` : ""}${opt.extra || ""}</label>`;
}
function renderLog(md) {
  const out = [];
  for (const line of md.split("\n")) {
    if (line.startsWith("## ")) out.push(`<div class="lt">◢ ${esc(line.slice(3).toUpperCase())}</div>`);
    else if (line.startsWith("*") && line.endsWith("*") && !line.startsWith("**")) out.push(`<div class="lm">${esc(line.replace(/^\*|\*$/g, ""))}</div>`);
    else if (line.startsWith("**") && line.endsWith("**")) out.push(`<div class="lh">// ${esc(line.replace(/\*/g, "").toUpperCase())}</div>`);
    else if (line.startsWith("- [x] ")) out.push(`<p class="lok">✓ ${esc(line.slice(6))}</p>`);
    else if (line.startsWith("- [ ] ")) out.push(`<p class="ladd">+ ${esc(line.slice(6))}</p>`);
    else if (line.trim() && line.trim() !== "---") out.push(`<p>${esc(line)}</p>`);
  }
  return `<div class="logview">${out.join("")}</div>`;
}
const cleanLines = (text) => [...new Set(text.split("\n").map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).filter(Boolean))];
const opt = (v, label, sel) => `<option value="${esc(v)}" ${sel ? "selected" : ""}>${esc(label)}</option>`;

// ---------- navigation ----------
const CRUMBS = { home: "HOME", wizard: "NEW LOG", projects: "PROJECTS", project: "PROJECT", project_form: "PROJECT EDITOR",
  history: "HISTORY", log: "LOG", classes: "CLASSES", class: "CLASS", class_form: "CLASS EDITOR", semester_form: "SEMESTER EDITOR",
  vault: "THE VAULT", settings: "SETTINGS" };
const TABS = [["home", "◉", "HOME"], ["classes", "◆", "CLASSES"], ["wizard", "+", "LOG", "add"], ["projects", "▲", "PROJECTS"],
  ["vault", "◈", "VAULT"], ["history", "≡", "HISTORY"]];
const TAB_OF = { project: "projects", project_form: "projects", class: "classes", class_form: "classes", semester_form: "classes", log: "history", settings: "history" };
const SAFE = new Set(["home", "projects", "project", "classes", "class", "vault", "history", "log", "settings"]);
function show(name, args = {}) {
  S.view = { name, args };
  render();
  window.scrollTo(0, 0);
}
function refreshIfSafe() { if (!S.locked && SAFE.has(S.view.name)) render(); }
function render() {
  for (const k of Object.keys(ACT)) delete ACT[k];
  const { name, args } = S.view;
  const tab = TAB_OF[name] || name;
  $("#tabs").innerHTML = TABS.map(([k, ic, lab, cls]) =>
    `<button class="${cls || ""} ${tab === k ? "on" : ""}" data-a="${on(() => k === "wizard" ? show("wizard", { fresh: !S.wiz }) : show(k))}"><b>${ic}</b>${lab}${k === "wizard" && S.wiz ? " ▸" : ""}</button>`).join("");
  let crumb = CRUMBS[name] || name.toUpperCase();
  if (name === "project" && store.project(args.pid)) crumb += " // " + store.project(args.pid).name.toUpperCase();
  if (name === "class" && store.klass(args.cid)) crumb += " // " + store.classLabel(store.klass(args.cid)).toUpperCase();
  typeCrumb(innerWidth < 600 ? crumb : "CORE SYSTEM // " + crumb);
  const main = $("#main");
  main.innerHTML = (SCREENS[name] || SCREENS.home)(args);
  main.classList.remove("fade"); void main.offsetWidth; main.classList.add("fade");
  animateBars(main); countUp(main);
  if (AFTER.length) { const fns = AFTER.splice(0); fns.forEach((f) => f(main)); }
}
const AFTER = [];
let crumbT = null;
function typeCrumb(text) {
  const el = $("#crumb"); let i = 0; clearInterval(crumbT);
  crumbT = setInterval(() => { i += 2; el.textContent = text.slice(0, i) + (i < text.length ? "▌" : ""); if (i >= text.length) clearInterval(crumbT); }, 18);
}

// ---------- screens ----------
const SCREENS = {};

SCREENS.home = () => {
  const t = B.today(), tw = B.isoDate(B.weekStart(t));
  const logs = store.data.logs;
  const days = logs.map((e) => B.parseISO(e.when));
  const streak = B.weekStreak(days);
  const hw = hoursOf(logs.filter((e) => B.isoDate(B.weekStart(B.parseISO(e.when))) === tw));
  const dues = store.dueSoon(7);
  const overdue = dues.some(([, a]) => B.dueText(a.due)[1] === "overdue");
  const going = store.data.classes.filter((c) => c.status === "In progress");
  const active = store.projects.filter((p) => p.status === "Active");
  const logged = new Set(days.map((d) => B.isoDate(B.weekStart(d))));
  const flags = []; for (let k = 11; k >= 0; k--) flags.push(logged.has(B.isoDate(B.addDays(B.weekStart(t), -7 * k))));
  const spark = store.hoursByWeek(12).map(([, r]) => B.sum(Object.values(r)));
  const h = new Date().getHours();
  const name = S.profile.name || "";
  const greet = (h < 12 ? "GOOD MORNING" : h < 17 ? "GOOD AFTERNOON" : "GOOD EVENING") + (name ? ", " + name.toUpperCase() : "");
  const sem = store.currentSemester();
  let sub = `${B.DAY[B.wd(t)]} ${String(t.getDate()).padStart(2, "0")} ${B.MON[t.getMonth()]} ${t.getFullYear()}`.toUpperCase();
  if (sem && sem.start && sem.end) {
    const a = B.parseISO(sem.start), b = B.parseISO(sem.end);
    if (t < a) sub += ` · ${sem.name.toUpperCase()} STARTS IN ${B.daysBetween(t, a)} DAYS`;
    else if (t <= b) sub += ` · ${sem.name.toUpperCase()} WEEK ${Math.floor(B.daysBetween(a, t) / 7) + 1} OF ${Math.floor(B.daysBetween(a, b) / 7) + 1}`;
  }
  // the week ring: one segment per week, oldest at the top, going clockwise
  const R = 64, cx = 90, cy = 90;
  const arc = (a0, a1, r) => { const p = (a) => [cx + r * Math.cos(a * Math.PI / 180), cy + r * Math.sin(a * Math.PI / 180)];
    const [x0, y0] = p(a0), [x1, y1] = p(a1); return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; };
  let segs = "";
  flags.forEach((onw, i) => {
    const a0 = -90 + i * 30 + 2, a1 = a0 + 26, nowk = i === 11;
    if (onw) segs += `<path d="${arc(a0, a1, R)}" stroke="${nowk ? "#0F4434" : "#0D3A47"}" stroke-width="15" fill="none"/>
      <path d="${arc(a0, a1, R)}" stroke="${nowk ? C.green : C.cyan}" stroke-width="7" fill="none" style="animation:pop .5s both;animation-delay:${i * 70}ms">${nowk ? '<animate attributeName="opacity" values="1;.35;1" dur="2s" repeatCount="indefinite"/>' : ""}</path>`;
    else segs += `<path d="${arc(a0, a1, R)}" stroke="#0B1E2A" stroke-width="7" fill="none"/>`;
  });
  let ticks = "";
  for (let k = 0; k < 60; k++) { const a = k * 6 * Math.PI / 180, major = k % 5 === 0, r1 = R + (major ? 8 : 13), r2 = R + 17;
    ticks += `<line x1="${(cx + r1 * Math.cos(a)).toFixed(1)}" y1="${(cy + r1 * Math.sin(a)).toFixed(1)}" x2="${(cx + r2 * Math.cos(a)).toFixed(1)}" y2="${(cy + r2 * Math.sin(a)).toFixed(1)}" stroke="${major ? C.mid : C.dim}" stroke-width="${major ? 2 : 1}"/>`; }
  const inner = [0, 120, 240].map((s) => `<path d="${arc(s, s + 64, R * 0.74)}" stroke="${C.mid}" stroke-width="2" fill="none"/>`).join("");
  const reads = [[hw, "HRS THIS WEEK", C.amber], [dues.length, "DUE IN 7 DAYS", overdue ? C.red : dues.length ? C.amber : C.cyan],
    [going.length, "CLASSES GOING", C.purple], [active.length, "PROJECTS", C.green]];
  const top = Math.max(...spark, 1);
  AFTER.push((root) => typeIn($(".greet", root), greet));
  let html = `<div class="hero">
    <svg class="ring" viewBox="0 0 180 180"><g class="spin">${ticks}</g>${segs}<g class="spin rev">${inner}</g>
      <circle cx="90" cy="90" r="${R * 0.6}" stroke="${C.dim}" fill="none"/>
      <text x="90" y="88" text-anchor="middle" fill="${C.cyan}" font-size="32" font-weight="700" font-family="var(--mono)" data-count="${streak}">0</text>
      <text x="90" y="106" text-anchor="middle" fill="${C.muted}" font-size="8" font-weight="700" font-family="var(--mono)">WEEK STREAK</text>
      <text x="90" y="118" text-anchor="middle" fill="${flags.some(Boolean) ? C.mid : C.dim}" font-size="8" font-family="var(--mono)">${flags.filter(Boolean).length}/12 WEEKS</text></svg>
    <div><div class="greet"></div><div class="small muted">${esc(sub)}</div>
      <div class="reads">${reads.map(([v, l, c]) => `<div><b style="color:${c}" data-count="${v}">0</b><span>${l}</span></div>`).join("")}</div>
      <div class="spark" title="Hours, last 12 weeks">${spark.map((v, i) => `<i style="--i:${i};height:${Math.max(v / top * 100, 6)}%;background:${i === 11 ? C.amber : v ? "#7A5F1E" : "#0B1E2A"}"></i>`).join("")}</div>
      <div class="tiny muted" style="margin-top:3px">HOURS · LAST 12 WEEKS</div></div></div>
    <div class="row-top"><button class="btn ${S.wiz ? "amber" : ""}" data-a="${on(() => show("wizard", { fresh: !S.wiz }))}">${S.wiz ? "▶ Continue draft" : "+ New log"}</button>
      <span class="grow"></span><button class="link" data-a="${on(() => show("history"))}" style="color:${C.grey}">≡ HISTORY</button>
      <button class="link" data-a="${on(() => show("settings"))}" style="color:${C.grey}">⚙ SETTINGS</button></div>`;
  let i = 0;
  if (!dues.length && !going.length && !active.length) html += `<p class="list-empty">Nothing in progress yet. Add your semester in Classes, or a project in Projects.</p>`;
  if (dues.length) {
    html += sec("DUE SOON", C.amber);
    for (const [c, a] of dues) {
      const [txt, lvl] = B.dueText(a.due); const col = { overdue: C.red, soon: C.amber }[lvl] || C.cyan;
      html += orow({ color: col, title: `${a.kind}: ${a.title}`, right: txt, rcol: col, sub: store.classLabel(c), open: () => show("class", { cid: c.id }),
        action: ["✓ DONE", () => { store.setAssignmentDone(c.id, a.id, true); toast(`Turned in: ${a.title}`, C.green); render(); }] }, i++);
    }
  }
  if (going.length) {
    html += sec("CLASSES", C.purple);
    for (const c of going) {
      const n = c.topics.length, d = c.topics.filter((x) => x.done).length, hh = hoursOf(store.classLogs(c.id));
      const dated = store.openAssignments(c).filter((a) => a.due);
      const nxt = c.topics.find((x) => !x.done);
      html += orow({ color: C.purple, title: store.classLabel(c), right: [n ? `${d}/${n} topics` : "", B.hoursText(hh)].filter(Boolean).join(" · "),
        sub: dated.length ? `Next due: ${dated[0].title}` : nxt ? `Next topic: ${nxt.text}` : `${c.credits || "?"} credits`,
        frac: n ? d / n : null, open: () => show("class", { cid: c.id }) }, i++);
    }
  }
  if (active.length) {
    html += sec("PROJECTS", C.green);
    for (const p of active) html += projectRow(p, i++, true);
  }
  return html;
};
function typeIn(el, text) {
  if (!el) return; let i = 0;
  const tick = () => { if (!el.isConnected) return; i++; el.innerHTML = esc(text.slice(0, i)) + '<span class="cur">▌</span>'; if (i < text.length) setTimeout(tick, 24); };
  tick();
}
function projectRow(p, i, home) {
  const n = p.steps.length, d = p.steps.filter((s) => s.done).length, nb = store.buyOpen(p).length;
  const hh = hoursOf(store.data.logs.filter((e) => e.project_id === p.id));
  const col = { Active: C.green, Paused: C.amber, Done: C.cyan }[p.status] || C.green;
  const nxt = p.steps.find((s) => !s.done);
  return orow({ color: col, rcol: home ? C.muted : col, title: p.name,
    right: [home ? "" : p.status, `${d}/${n} steps`, nb ? `${nb} to buy` : "", B.hoursText(hh)].filter(Boolean).join(" · "),
    sub: nxt ? `Next step: ${nxt.text}` : "All steps complete ✓", frac: n ? d / n : null, open: () => show("project", { pid: p.id }) }, i);
}
function classRow(c, i) {
  const n = c.topics.length, d = c.topics.filter((t) => t.done).length, logs = store.classLogs(c.id).length, hh = hoursOf(store.classLogs(c.id));
  const col = { "In progress": C.purple, Completed: C.cyan, Dropped: C.grey }[c.status];
  const bits = [c.status]; if (n) bits.push(`${d}/${n} topics`); bits.push(plural(logs, "log")); if (hh) bits.push(B.hoursText(hh)); if (c.grade) bits.push(`grade ${c.grade}`);
  const nxt = c.topics.find((t) => !t.done);
  let sub = nxt ? `Next topic: ${nxt.text}` : (n ? "All topics covered ✓" : `${c.credits || "?"} credits`);
  const dated = store.openAssignments(c).filter((a) => a.due);
  if (dated.length && c.status === "In progress") sub = `Next due: ${dated[0].title} · ${B.dueText(dated[0].due)[0].toLowerCase()}`;
  return orow({ color: col, rcol: col, title: store.classLabel(c), right: bits.join(" · "), sub,
    frac: n ? d / n : (c.status === "Completed" ? 1 : null), open: () => show("class", { cid: c.id }) }, i);
}

// ----- the log wizard -----
function newWizard(pid, cid) {
  return { step: 0, when: B.isoMin(new Date()), title: "", type: pid ? "Project" : "Class", course: "", project_id: pid || null,
    update_steps: true, related_to: null, class_id: cid || null, update_topics: true, topic_idx: [], learned: "", built: "", stuck: "",
    next: "", step_idx: [], buy_new: [], buy_bought: [], hours: "", assign_new: [], assign_done: [], edit_id: null };
}
function wizFromLog(e) {
  const w = newWizard();
  for (const [k] of B.TEXT_STEPS) w[k] = e[k] || "";
  Object.assign(w, { when: e.when, title: e.title, type: e.type, course: e.course || "", project_id: e.project_id || null,
    class_id: e.class_id || null, related_to: e.related_to || null, hours: e.hours ? B.fmtG(e.hours) : "",
    update_steps: false, update_topics: false, edit_id: e.id });
  return w;
}
function wizSteps(w) {
  const steps = ["what", ...B.TEXT_STEPS.map((t) => t[0])];
  if (w.edit_id) return steps.concat(["review"]);
  if (w.type === "Class" && store.klass(w.class_id)) steps.splice(steps.indexOf("stuck") + 1, 0, "assign");
  const isP = w.type === "Project" && store.project(w.project_id);
  if (isP) steps.splice(steps.indexOf("stuck") + 1, 0, "buy");
  if (isP && w.update_steps) steps.push("checklist");
  const c = w.type === "Class" ? store.klass(w.class_id) : null;
  if (c && c.topics.length && w.update_topics) steps.push("topics");
  return steps.concat(["review"]);
}
function saveDraft() { if (S.wiz) LS.set("draft", S.wiz); else LS.del("draft"); }
let draftT = null;
const draftSoon = () => { clearTimeout(draftT); draftT = setTimeout(saveDraft, 400); };
function toEntry(w) {
  const p = w.type === "Project" ? store.project(w.project_id) : null;
  const c = w.type === "Class" ? store.klass(w.class_id) : null;
  const tidx = c && w.update_topics ? w.topic_idx.filter((i) => i < c.topics.length && !c.topics[i].done) : [];
  const when = B.parseISO(w.when) || new Date();
  const idx = p && w.update_steps ? w.step_idx : [];
  const bought = p ? w.buy_bought.filter((i) => i < store.buyList(p).length && !store.buyList(p)[i].bought) : [];
  const doneA = c ? (w.assign_done || []).map((i) => store.assignment(c, i)).filter((a) => a && !a.done) : [];
  let hours = parseFloat(w.hours); hours = hours ? hours : null;
  const e = { when: B.isoMin(when), title: w.title.trim(), hours,
    assign_added: c ? (w.assign_new || []).slice() : [], assign_done_ids: doneA.map((a) => a.id), assign_done: doneA.map((a) => `${a.kind}: ${a.title}`),
    type: w.type, course: c ? store.classLabel(c) : "", class_id: c ? c.id : null, topic_idx: tidx,
    topics_done: c ? tidx.map((i) => c.topics[i].text) : [], project_id: p ? p.id : null, project_name: p ? p.name : "", related_to: w.related_to };
  for (const [k] of B.TEXT_STEPS) e[k] = (w[k] || "").trim();
  Object.assign(e, { step_idx: idx, steps_done: p ? idx.filter((i) => i < p.steps.length).map((i) => p.steps[i].text) : [],
    buy_added: p ? w.buy_new.slice() : [], buy_bought_idx: p ? bought : [], buy_bought: p ? bought.map((i) => B.itemText(store.buyList(p)[i])) : [] });
  return e;
}
const TA = 'autocapitalize="sentences" autocorrect="on" spellcheck="true"';

SCREENS.wizard = (args) => {
  if (args.fresh || !S.wiz || args.pid || args.cid) {
    const old = S.wiz;
    S.wiz = newWizard(args.pid, args.cid);
    if (old && !old.edit_id && (old.title || B.TEXT_STEPS.some(([k]) => old[k]))) toast("Started a new log. Your unfinished draft was replaced.", C.amber);
    S.view.args = {};
    saveDraft();
  }
  const w = S.wiz = Object.assign(newWizard(), S.wiz);
  const steps = wizSteps(w);
  w.step = Math.min(w.step, steps.length - 1);
  const key = steps[w.step];
  const bind = (k) => `data-i="${on((el) => { w[k] = el.value; draftSoon(); })}"`;
  const toggleIn = (k, v) => (el) => { const s = new Set(w[k]); el.checked ? s.add(v) : s.delete(v); w[k] = [...s]; draftSoon(); };
  let body = "";
  if (key === "what") {
    const cs = store.data.classes.filter((c) => c.status === "In progress");
    const sem = store.currentSemester();
    cs.sort((a, b) => ((sem && a.semester_id === sem.id ? 0 : 1) - (sem && b.semester_id === sem.id ? 0 : 1)) || B.cmp(store.classLabel(a), store.classLabel(b)));
    const curC = store.klass(w.class_id); if (curC && !cs.includes(curC)) cs.unshift(curC);
    if (w.type === "Class" && !curC && cs.length) w.class_id = cs[0].id;
    const ps = store.projects.filter((p) => p.status !== "Done");
    const curP = store.project(w.project_id); if (curP && !ps.includes(curP)) ps.push(curP);
    if (w.type === "Project" && !curP && ps.length) w.project_id = ps[0].id;
    const recent = store.logs.slice(0, 40);
    const names = { Class: "In class", Project: "Building a project", Other: "Other" };
    let extra = "";
    if (w.type === "Class") {
      extra = `<label class="f">Which class?</label><div class="addrow" style="grid-template-columns:minmax(0,1fr) auto">
        ${cs.length ? `<select data-c="${on((el) => { w.class_id = el.value; draftSoon(); render(); })}">${cs.map((c) => opt(c.id, store.classLabel(c), c.id === w.class_id)).join("")}</select>` : `<div class="muted small" style="align-self:center">No classes yet. Add your classes first.</div>`}
        <button class="btn sm purple" data-a="${on(() => show("class_form", { returnTo: "wizard" }))}">+ Add class</button></div>`;
      const ch = store.klass(w.class_id);
      if (ch && ch.topics.length && !w.edit_id) extra += checkRow("Tick off the topics I covered in this log", w.update_topics, (el) => { w.update_topics = el.checked; draftSoon(); }, { color: C.purple });
    } else if (w.type === "Project") {
      extra = `<label class="f">Which project?</label><div class="addrow" style="grid-template-columns:minmax(0,1fr) auto">
        ${ps.length ? `<select data-c="${on((el) => { w.project_id = el.value; draftSoon(); })}">${ps.map((p) => opt(p.id, p.name, p.id === w.project_id)).join("")}</select>` : `<div class="muted small" style="align-self:center">No projects yet.</div>`}
        <button class="btn sm green" data-a="${on(() => show("project_form", { returnTo: "wizard" }))}">+ New project</button></div>`;
      if (ps.length && !w.edit_id) extra += checkRow("Update this project's checklist in this log", w.update_steps, (el) => { w.update_steps = el.checked; draftSoon(); }, { color: C.green });
    }
    body = `<h1>What are you logging?</h1><p class="muted small">Pick what this was, give it a name, and link it to a project or earlier log.</p>
      <label class="f">Name (what you worked on)</label><input type="text" value="${esc(w.title)}" placeholder="e.g. Loops in Python, Wired the ESP32 screen" ${TA} ${bind("title")}>
      <label class="f">Date and time</label><input type="datetime-local" value="${esc(w.when)}" ${bind("when")}>
      <label class="f">What was it?</label><div class="seg">${B.TYPES.map((t) => `<button class="${w.type === t ? "on" : ""}" data-a="${on(() => { w.type = t; draftSoon(); render(); })}">${names[t]}</button>`).join("")}</div>
      ${extra}
      <label class="f">Is this a follow-up to an earlier log?</label>
      <select data-c="${on((el) => { w.related_to = el.value || null; draftSoon(); })}">${opt("", "No, it's something new", !w.related_to)}${recent.filter((e) => e.id !== w.edit_id).map((e) => opt(e.id, `${B.monDay(B.parseISO(e.when))} · ${e.title}`, e.id === w.related_to)).join("")}</select>`;
  } else if (B.SECTION_TITLES[key]) {
    const [, q, hint] = B.TEXT_STEPS.find((t) => t[0] === key);
    body = `<h1>${esc(q)}</h1><p class="muted small">${esc(hint)}</p>`;
    if (key === "built") body += `<div class="row-top"><b class="small">Hours spent</b><input type="number" inputmode="decimal" step="0.25" min="0" max="168" value="${esc(w.hours)}" placeholder="0" style="width:96px;color:${C.amber};font-weight:700;text-align:center" ${bind("hours")}><span class="tiny muted">optional · adds up in the Vault</span></div>`;
    body += `<textarea rows="10" ${TA} ${bind(key)} id="wbox">${esc(w[key])}</textarea>`;
    AFTER.push(() => { const b = $("#wbox"); if (b && matchMedia("(min-width:820px)").matches) b.focus(); });
  } else if (key === "buy") {
    const p = store.project(w.project_id), items = store.buyList(p);
    const openIdx = items.map((it, i) => [it, i]).filter(([it]) => !it.bought).map(([, i]) => i);
    const add = () => {
      const t = $("#bi").value.trim(); if (!t) { $("#berr").textContent = "Type the item first."; return; }
      let price; try { price = B.parsePrice($("#bp").value); } catch (e) { $("#berr").textContent = "Price should be a number, like 12 or 12.50."; return; }
      w.buy_new.push({ text: t, price }); saveDraft(); render(); setTimeout(() => { const x = $("#bi"); if (x) x.focus(); }, 50);
    };
    const enter = on(add);
    const total = B.sum(w.buy_new.map((it) => it.price || 0)) + B.sum(openIdx.map((i) => items[i].price || 0));
    body = `<h1>What do you need to buy for ${esc(p.name)}?</h1><p class="muted small">Add parts, tools or supplies. Tick anything already on the list that you bought.</p>
      <div class="addrow"><input id="bi" type="text" placeholder="Item, e.g. USB-C data cable" ${TA} data-enter="${enter}"><input id="bp" type="text" inputmode="decimal" placeholder="$" data-enter="${enter}"><button class="btn green" data-a="${enter}">ADD</button></div><div class="err" id="berr"></div>
      ${w.buy_new.length ? sec("ADDING IN THIS LOG", C.muted) : ""}
      ${w.buy_new.map((it, j) => `<div class="chk"><span class="t">+ ${esc(it.text)}</span><span class="r">${esc(B.money(it.price))}</span><button class="link" style="color:${C.muted}" data-a="${on(() => { w.buy_new.splice(j, 1); saveDraft(); render(); })}">✕</button></div>`).join("")}
      ${openIdx.length ? sec("ALREADY ON THE LIST · TICK WHAT YOU BOUGHT", C.muted) : ""}
      ${openIdx.map((i) => checkRow(items[i].text, w.buy_bought.includes(i), toggleIn("buy_bought", i), { color: C.green, right: B.money(items[i].price) })).join("")}
      ${!w.buy_new.length && !openIdx.length ? `<p class="list-empty">Nothing on the list yet. Add anything you'll need to buy, or press Next.</p>` : ""}
      ${total ? `<p class="small"><b>Estimated total still to buy: ${esc(B.money(total))}</b></p>` : ""}`;
  } else if (key === "assign") {
    const c = store.klass(w.class_id), opens = store.openAssignments(c);
    const add = () => {
      const t = $("#at").value.trim(); if (!t) { $("#aerr").textContent = "Type what's due first."; return; }
      w.assign_new.push({ title: t, due: $("#ad").value || null, kind: $("#ak").value }); saveDraft(); render();
    };
    const enter = on(add);
    body = `<h1>Anything due for ${esc(c.code || c.name)}?</h1><p class="muted small">Add homework, quizzes and exams with due dates. Tick anything you turned in.</p>
      <div class="addrow three"><input class="full" id="at" type="text" placeholder="e.g. Lab 7: loops" ${TA} data-enter="${enter}"><input id="ad" type="date" aria-label="Due date">
      <select id="ak">${B.ASSIGN_KINDS.map((k) => opt(k, k)).join("")}</select><button class="btn purple" data-a="${enter}">ADD</button></div><div class="err" id="aerr"></div>
      ${w.assign_new.length ? sec("ADDING IN THIS LOG", C.muted) : ""}
      ${w.assign_new.map((a, j) => { const d = a.due ? B.dueText(a.due) : null; return `<div class="chk"><span class="t">+ ${esc(a.kind)}: ${esc(a.title)}</span>${d ? `<span class="r" style="color:${{ overdue: C.red, soon: C.amber }[d[1]] || C.muted}">${d[0]}</span>` : ""}<button class="link" style="color:${C.muted}" data-a="${on(() => { w.assign_new.splice(j, 1); saveDraft(); render(); })}">✕</button></div>`; }).join("")}
      ${opens.length ? sec("ALREADY ON THE LIST · TICK WHAT YOU TURNED IN", C.muted) : ""}
      ${opens.map((a) => { const d = a.due ? B.dueText(a.due) : null; return checkRow(`${a.kind}: ${a.title}`, w.assign_done.includes(a.id), toggleIn("assign_done", a.id), { color: C.purple, right: d ? d[0] : "", rcol: d ? ({ overdue: C.red, soon: C.amber }[d[1]] || C.muted) : "" }); }).join("")}
      ${!w.assign_new.length && !opens.length ? `<p class="list-empty">Nothing due yet. Add anything coming up, or press Next.</p>` : ""}`;
  } else if (key === "topics") {
    const c = store.klass(w.class_id);
    body = `<h1>Topics covered in ${esc(store.classLabel(c))}</h1><p class="muted small">Tick every topic you covered. They're saved when you send this log.</p>
      ${c.topics.map((t, i) => t.done ? checkRow(`${t.text}   (covered)`, true, () => {}, { disabled: true, cls: "done" }) : checkRow(t.text, w.topic_idx.includes(i), toggleIn("topic_idx", i), { color: C.purple })).join("")}`;
  } else if (key === "checklist") {
    const p = store.project(w.project_id);
    body = `<h1>Progress on ${esc(p.name)}</h1><p class="muted small">Tick every step you finished. They're marked done when you send this log.</p>
      ${p.steps.map((s, i) => s.done ? checkRow(`${s.text}   (done)`, true, () => {}, { disabled: true, cls: "done" }) : checkRow(s.text, w.step_idx.includes(i), toggleIn("step_idx", i), { color: C.green })).join("")}
      ${!p.steps.length ? `<p class="list-empty">This project has no steps yet. Add them from the Projects screen.</p>` : ""}`;
  } else {
    body = `<h1>Review and send</h1><p class="muted small">This is saved on this device and synced to your Mac and LOG.md on GitHub.</p><div class="panel">${renderLog(store.logMarkdown(toEntry(w)))}</div>`;
  }
  const go = (delta) => {
    const err = $("#werr");
    if (key === "what" && delta > 0) {
      if (!w.title.trim()) return (err.textContent = "Give it a name first.");
      if (!B.parseISO(w.when)) return (err.textContent = "Pick the date and time.");
      if (w.type === "Project" && !store.project(w.project_id)) return (err.textContent = "Pick a project or make a new one.");
      if (w.type === "Class" && !store.klass(w.class_id)) return (err.textContent = "Pick a class or add one.");
    }
    if (key === "built" && delta > 0 && String(w.hours).trim()) {
      const h = Number(w.hours); if (!(h >= 0 && h <= 168)) return (err.textContent = "Hours should be a number, like 2 or 1.5.");
    }
    w.step += delta; saveDraft(); render(); window.scrollTo(0, 0);
  };
  const send = () => {
    if (!(B.TEXT_STEPS.some(([k]) => (w[k] || "").trim()) || w.buy_new.length || w.buy_bought.length || w.step_idx.length || w.topic_idx.length || w.assign_new.length || w.assign_done.length))
      return ($("#werr").textContent = "Write something in at least one step first.");
    if (w.edit_id && store.log(w.edit_id)) {
      const e = store.updateLog(w.edit_id, toEntry(w)); S.wiz = null; saveDraft(); toast("Log updated", C.green); return show("log", { lid: e.id });
    }
    const e = store.addLog(toEntry(w)); S.wiz = null; saveDraft(); toast(`Logged: ${e.title}`, C.green); show("home");
  };
  const discard = (el) => { el.dataset.orig = el.textContent; confirmBtn(el, "CONFIRM", () => { S.wiz = null; saveDraft(); toast(w.edit_id ? "Edit cancelled" : "Draft discarded"); show("home"); }); };
  return `<div class="wiz"><div class="row-top"><span class="pill" style="color:${C.cyan}">STEP ${String(w.step + 1).padStart(2, "0")}/${String(steps.length).padStart(2, "0")}</span>
      ${w.edit_id ? `<b class="small" style="color:${C.amber}">EDITING A SAVED LOG</b>` : ""}<span class="grow"></span>
      <button class="btn sm ghost" data-a="${on(discard)}">${w.edit_id ? "CANCEL EDIT" : "DISCARD"}</button></div>
    ${bar((w.step + 1) / steps.length, C.cyan)}<div style="height:8px"></div>${body}
    <div class="err" id="werr"></div>
    <div class="wiz-foot">${w.step > 0 ? `<button class="btn ghost" data-a="${on(() => go(-1))}">Back</button>` : ""}
      ${key === "review" ? `<button class="btn green" data-a="${on(send)}">${w.edit_id ? "Save changes" : "Send log"}</button>` : `<button class="btn" data-a="${on(() => go(1))}">Next →</button>`}</div></div>`;
};

// ----- projects -----
SCREENS.projects = () => {
  const order = { Active: 0, Paused: 1, Done: 2 };
  const ps = store.projects.slice().sort((a, b) => (order[a.status] - order[b.status]) || B.cmp(a.name.toLowerCase(), b.name.toLowerCase()));
  return `<div class="row-top"><h1 class="grow">Projects</h1><button class="btn sm green" data-a="${on(() => show("project_form"))}">+ New project</button></div>
    ${ps.length ? ps.map((p, i) => projectRow(p, i)).join("") : `<p class="list-empty">No projects yet. Press + New project, give it a name, and type its steps one per line. They become a checklist you can tick off as you go.</p>`}`;
};
SCREENS.project = ({ pid }) => {
  const p = store.project(pid);
  if (!p) { setTimeout(() => show("projects")); return ""; }
  const done = p.steps.filter((s) => s.done).length;
  const ph = hoursOf(store.data.logs.filter((e) => e.project_id === p.id));
  const nxt = p.steps.findIndex((s) => !s.done);
  const items = store.buyList(p), total = store.buyTotal(p);
  const shown = items.map((it, i) => [it, i]).filter(([it]) => !it.bought).concat(items.map((it, i) => [it, i]).filter(([it]) => it.bought).slice(-8));
  const addItem = () => {
    const t = $("#bi").value.trim(); if (!t) return;
    let price; try { price = B.parsePrice($("#bp").value); } catch (e) { $("#berr").textContent = "Price should be a number, like 12 or 12.50."; return; }
    store.addBuy(pid, t, price); render(); setTimeout(() => { const x = $("#bi"); if (x) x.focus(); }, 50);
  };
  const enter = on(addItem);
  return `<div class="row-top"><button class="link" data-a="${on(() => show("projects"))}">← Projects</button><span class="grow"></span>
      <button class="btn sm ghost" data-a="${on(() => show("project_form", { pid }))}">Edit</button>
      <button class="btn sm green" data-a="${on(() => show("wizard", { pid }))}">Log work on this</button></div>
    <h1>${esc(p.name)}</h1>${p.desc ? `<p class="muted small" style="margin:0 0 8px">${esc(p.desc)}</p>` : ""}
    <div class="seg" style="max-width:360px">${["Active", "Paused", "Done"].map((s) => `<button class="${p.status === s ? "on" : ""}" data-a="${on(() => { store.setStatus(pid, s); render(); })}">${s}</button>`).join("")}</div>
    <div style="margin:14px 0 4px">${bar(p.steps.length ? done / p.steps.length : 0, C.green)}</div>
    <div class="small muted">${done} of ${p.steps.length} steps done${ph ? ` · ${B.hoursText(ph)} logged` : ""}</div>
    <div class="cols"><div>${sec("CHECKLIST", C.cyan)}
      ${p.steps.map((s, i) => checkRow(s.text, s.done, (el) => { store.setStep(pid, i, el.checked); render(); },
        { color: C.green, cls: (i === nxt ? "cur" : "") + (s.done ? " done" : ""), right: i === nxt ? "current step" : (s.done && s.done_at ? B.monDay(B.parseISO(s.done_at)) : ""), rcol: i === nxt ? C.cyan : "" })).join("")}
      ${!p.steps.length ? `<p class="list-empty">No steps yet. Press Edit to add them.</p>` : ""}</div>
    <div>${sec("NEED TO BUY" + (total ? ` · ABOUT ${B.money(total)}` : ""), C.cyan)}
      <div class="addrow"><input id="bi" type="text" placeholder="Add item" ${TA} data-enter="${enter}"><input id="bp" type="text" inputmode="decimal" placeholder="$" data-enter="${enter}"><button class="btn sm green" data-a="${enter}">ADD</button></div><div class="err" id="berr"></div>
      ${shown.map(([it, i]) => checkRow(it.text, it.bought, (el) => { store.setBought(pid, i, el.checked); render(); }, { color: C.green, cls: it.bought ? "done" : "", right: B.money(it.price),
        extra: `<button class="link" style="color:${C.muted};padding:8px" data-a="${on(() => { store.removeBuy(pid, i); render(); })}">✕</button>` })).join("")}
      ${!items.length ? `<p class="list-empty">Nothing to buy yet.</p>` : ""}
      ${sec("ACTIVITY", C.cyan)}${p.activity.slice(0, 80).map((a) => `<div class="actline"><small>${esc(dateLabel(a.at))}</small>${esc(a.text)}</div>`).join("")}</div></div>`;
};
SCREENS.project_form = ({ pid, returnTo }) => {
  const p = pid ? store.project(pid) : null;
  const back = () => returnTo === "wizard" ? show("wizard") : p ? show("project", { pid }) : show("projects");
  const save = () => {
    const n = $("#pn").value.trim(), lines = cleanLines($("#ps").value);
    if (!n) return ($("#perr").textContent = "Give the project a name.");
    if (store.projects.some((x) => x.name.toLowerCase() === n.toLowerCase() && x !== p)) return ($("#perr").textContent = "You already have a project with that name.");
    if (p) { store.updateProject(pid, n, $("#pd").value, lines); show("project", { pid }); }
    else {
      const np = store.addProject(n, $("#pd").value, lines);
      if (returnTo === "wizard" && S.wiz) { Object.assign(S.wiz, { project_id: np.id, type: "Project" }); saveDraft(); show("wizard"); }
      else show("project", { pid: np.id });
    }
    toast("Project saved", C.green);
  };
  return `<button class="link" data-a="${on(back)}">← Back</button><h1>${p ? "Edit project" : "New project"}</h1>
    <label class="f">Project name</label><input id="pn" type="text" value="${esc(p ? p.name : "")}" placeholder="e.g. EV range calculator" ${TA}>
    <label class="f">What is it? (optional)</label><input id="pd" type="text" value="${esc(p ? p.desc : "")}" placeholder="One line on what it does and why" ${TA}>
    <label class="f">Steps, one per line, in order</label><p class="tiny muted" style="margin:0 0 6px">Each line becomes a checkbox. Finished steps stay finished if you keep their wording.</p>
    <textarea id="ps" rows="9" ${TA}>${esc(p ? p.steps.map((s) => s.text).join("\n") : "")}</textarea>
    <div class="err" id="perr"></div>
    <div class="row-top">${p ? `<button class="btn ghost" data-a="${on((el) => { el.dataset.orig = "Delete"; confirmBtn(el, "Tap again to delete", () => { store.deleteProject(pid); show("projects"); }); })}">Delete</button>` : ""}
      <span class="grow"></span><button class="btn green" data-a="${on(save)}">Save project</button></div>`;
};

// ----- classes -----
SCREENS.classes = ({ sid }) => {
  const sem = store.semester(sid) || store.currentSemester();
  let html = `<div class="row-top"><h1 class="grow">Classes</h1>`;
  if (!sem) return html + `</div><p class="muted">Start by adding a semester, like Spring 2027 at MassBay, with its start and end dates. Then add each class you're taking.</p>
    <button class="btn purple" data-a="${on(() => show("semester_form"))}">+ New semester</button>`;
  const sems = store.semesters;
  html += `<select style="width:auto;max-width:220px;font-weight:700" data-c="${on((el) => show("classes", { sid: el.value }))}">${sems.map((x) => opt(x.id, x.name, x.id === sem.id)).join("")}</select></div>
    <div class="row-top"><button class="btn sm purple" data-a="${on(() => show("class_form", { semId: sem.id }))}">+ Add class</button>
      <button class="btn sm ghost" data-a="${on(() => show("semester_form", { sid: sem.id }))}">Edit semester</button>
      <button class="btn sm ghost" data-a="${on(() => show("semester_form"))}">+ New semester</button></div>`;
  const cs = store.classesIn(sem.id);
  const credits = B.sum(cs.map((c) => c.credits || 0));
  const [gpa] = store.gpa(cs);
  const bits = [sem.school || ""];
  if (sem.start && sem.end) bits.push(`${B.dayText(sem.start)} → ${B.dayText(sem.end)}`);
  bits.push(plural(cs.length, "class", "classes"), `${B.fmtG(credits)} credits`);
  if (gpa !== null) bits.push(`semester GPA ${gpa.toFixed(2)}`);
  html += `<div class="panel" style="margin:10px 0"><div class="small">${esc(bits.filter(Boolean).join(" · "))}</div>`;
  const prog = store.semesterProgress(sem);
  if (prog !== null) {
    const a = B.parseISO(sem.start), b = B.parseISO(sem.end), t = B.today();
    const totalWk = Math.floor(B.daysBetween(a, b) / 7) + 1;
    const wk = Math.max(Math.min(Math.floor(B.daysBetween(a, t) / 7) + 1, totalWk), 0);
    html += `<div style="margin:10px 0 6px">${bar(prog, C.cyan)}</div><div class="tiny muted">${t < a ? "Starts " + B.dayText(sem.start) : prog < 1 ? `Week ${wk} of ${totalWk} · ${Math.round(prog * 100)}% through the semester` : "Semester finished"}</div>`;
  } else html += `<div class="tiny muted" style="margin-top:6px">Add start and end dates (Edit semester) to see how far through you are.</div>`;
  html += `</div>`;
  const order = { "In progress": 0, Completed: 1, Dropped: 2 };
  html += cs.length ? cs.slice().sort((a, b) => (order[a.status] - order[b.status]) || B.cmp(store.classLabel(a), store.classLabel(b))).map((c, i) => classRow(c, i)).join("")
    : `<p class="list-empty">No classes in this semester yet. Press + Add class.</p>`;
  return html;
};
SCREENS.class = ({ cid, tab }) => {
  const c = store.klass(cid);
  if (!c) { setTimeout(() => show("classes")); return ""; }
  const sem = store.semester(c.semester_id);
  const logs = store.classLogs(cid), hh = hoursOf(logs);
  const n = c.topics.length, done = c.topics.filter((t) => t.done).length;
  const nxt = c.topics.findIndex((t) => !t.done);
  const opens = store.openAssignments(c);
  tab = tab || "due";
  const addA = () => {
    const t = $("#at").value.trim(); if (!t) return;
    store.addAssignment(cid, t, $("#ad").value || null, $("#ak").value); render();
  };
  const enter = on(addA);
  let tabBody = "";
  if (tab === "due") {
    const doneList = store.assignments(c).filter((a) => a.done).slice(-10);
    tabBody = `<div class="addrow three"><input class="full" id="at" type="text" placeholder="Add homework, a quiz, an exam..." ${TA} data-enter="${enter}"><input id="ad" type="date" aria-label="Due date">
      <select id="ak">${B.ASSIGN_KINDS.map((k) => opt(k, k)).join("")}</select><button class="btn sm purple" data-a="${enter}">ADD</button></div>
      ${opens.concat(doneList).map((a) => { const d = a.due && !a.done ? B.dueText(a.due) : null;
        return checkRow(a.title, a.done, (el) => { store.setAssignmentDone(cid, a.id, el.checked); render(); }, { color: C.purple, cls: a.done ? "done" : "",
          right: (a.kind.toUpperCase()) + (d ? " · " + d[0].replace("DUE ", "") : ""), rcol: d ? ({ overdue: C.red, soon: C.amber }[d[1]] || C.mid) : "",
          extra: `<button class="link" style="color:${C.muted};padding:8px" data-a="${on(() => { store.removeAssignment(cid, a.id); render(); })}">✕</button>` }); }).join("")}
      ${!opens.length && !doneList.length ? `<p class="list-empty">Nothing due. Add homework, quizzes and exams as they're assigned.</p>` : ""}`;
  } else if (tab === "learned") {
    const ll = logs.filter((e) => (e.learned || "").trim());
    tabBody = ll.length ? ll.map((e) => `<div class="actline"><small>${esc(B.monDay(B.parseISO(e.when)))} · ${esc(e.title)}</small><span style="white-space:pre-wrap">${esc(e.learned.trim())}</span></div>`).join("")
      : `<p class="list-empty">Nothing yet. Log class work and it shows up here.</p>`;
  } else {
    tabBody = c.activity.slice(0, 60).map((a) => `<div class="actline"><small>${esc(dateLabel(a.at))}</small>${esc(a.text)}</div>`).join("");
  }
  return `<div class="row-top"><button class="link" data-a="${on(() => show("classes", { sid: c.semester_id }))}">← Classes</button><span class="grow"></span>
      <button class="btn sm ghost" data-a="${on(() => show("class_form", { cid }))}">Edit</button>
      <button class="btn sm purple" data-a="${on(() => show("wizard", { cid }))}">Log class work</button></div>
    <h1>${esc(store.classLabel(c))}</h1>
    <div class="small muted">${esc(sem ? sem.name : "No semester")} · ${c.credits ? B.fmtG(c.credits) : "?"} credits · ${plural(logs.length, "log")}${hh ? " · " + B.hoursText(hh) : ""}</div>
    <div class="seg" style="margin-top:10px">${B.CLASS_STATUSES.map((s) => `<button class="${c.status === s ? "on" : ""}" data-a="${on(() => { store.setClassStatus(cid, s); render(); })}">${s}</button>`).join("")}</div>
    <div style="margin:14px 0 4px">${bar(n ? done / n : 0, C.purple)}</div>
    <div class="row-top"><span class="small muted grow">${n ? `${done} of ${n} topics covered` : "No topics yet. Add them with Edit."}</span>
      <span class="small muted">Final grade</span><select style="width:84px;min-height:38px;font-weight:700" data-c="${on((el) => { store.setGrade(cid, el.value); render(); })}">${B.GRADES.map((g) => opt(g, g, (c.grade || B.GRADES[0]) === g)).join("")}</select></div>
    <div class="cols even"><div>${sec("TOPICS", C.purple)}
      ${c.topics.map((t, i) => checkRow(t.text, t.done, (el) => { store.setTopic(cid, i, el.checked); render(); }, { color: C.purple, cls: (i === nxt ? "cur" : "") + (t.done ? " done" : ""),
        right: i === nxt ? "up next" : (t.done && t.done_at ? B.monDay(B.parseISO(t.done_at)) : ""), rcol: i === nxt ? C.purple : "" })).join("")}
      ${!n ? `<p class="list-empty">Paste your syllabus topics with Edit. Each line becomes a checkbox.</p>` : ""}</div>
    <div><div class="tabsw">${[["due", `DUE (${opens.length})`], ["learned", "LEARNED"], ["activity", "ACTIVITY"]].map(([k, l]) => `<button class="${tab === k ? "on" : ""}" data-a="${on(() => show("class", { cid, tab: k }))}">${l}</button>`).join("")}</div>${tabBody}</div></div>`;
};
SCREENS.semester_form = ({ sid, returnTo }) => {
  const x = sid ? store.semester(sid) : null;
  const back = () => returnTo === "class_form" ? show("class_form", {}) : show("classes", sid ? { sid } : {});
  const save = () => {
    const n = $("#sn").value.trim(); const err = $("#serr");
    if (!n) return (err.textContent = "Give the semester a name.");
    const sd = $("#ss").value || null, ed = $("#se").value || null;
    if (sd && ed && ed <= sd) return (err.textContent = "The last day has to be after the first day.");
    const nx = store.saveSemester(sid, n, $("#sc").value, sd, ed);
    toast(`Semester saved: ${n}`, C.green);
    returnTo === "class_form" ? show("class_form", { semId: nx.id }) : show("classes", { sid: nx.id });
  };
  return `<button class="link" data-a="${on(back)}">← Back</button><h1>${x ? "Edit semester" : "New semester"}</h1>
    <label class="f">Semester</label><input id="sn" type="text" value="${esc(x ? x.name : "")}" placeholder="e.g. Spring 2027">
    <label class="f">School</label><input id="sc" type="text" value="${esc(x ? x.school || "" : "")}" placeholder="e.g. MassBay Community College">
    <div class="cols even"><div><label class="f">First day of classes</label><input id="ss" type="date" value="${esc(x && x.start || "")}"></div>
      <div><label class="f">Last day (finals)</label><input id="se" type="date" value="${esc(x && x.end || "")}"></div></div>
    <p class="tiny muted">Dates are optional. With them, Classes shows which week you're in.</p><div class="err" id="serr"></div>
    <div class="row-top">${x ? `<button class="btn ghost" data-a="${on((el) => { if (store.classesIn(sid).length) return ($("#serr").textContent = "Move or delete this semester's classes first."); el.dataset.orig = "Delete"; confirmBtn(el, "Tap again to delete", () => { store.deleteSemester(sid); show("classes"); }); })}">Delete</button>` : ""}
      <span class="grow"></span><button class="btn purple" data-a="${on(save)}">Save semester</button></div>`;
};
SCREENS.class_form = ({ cid, semId, returnTo }) => {
  const c = cid ? store.klass(cid) : null;
  const sems = store.semesters;
  if (!sems.length) { setTimeout(() => { show("semester_form", { returnTo: "class_form" }); toast("Add the semester first, then its classes.", C.amber); }); return ""; }
  const cur = store.semester(c ? c.semester_id : semId) || store.currentSemester();
  const back = () => returnTo === "wizard" ? show("wizard") : c ? show("class", { cid }) : show("classes", semId ? { sid: semId } : {});
  const save = () => {
    const n = $("#cn").value.trim(), err = $("#cerr");
    if (!n) return (err.textContent = "Give the class a name.");
    const crt = $("#cr").value.trim(); let cr = null;
    if (crt) { cr = Number(crt); if (!isFinite(cr)) return (err.textContent = "Credits should be a number, like 3 or 4."); }
    const nc = store.saveClass(cid, $("#csem").value, $("#cc").value, n, cr, cleanLines($("#ct").value));
    toast(`Class saved: ${store.classLabel(nc)}`, C.green);
    if (returnTo === "wizard" && S.wiz) { Object.assign(S.wiz, { class_id: nc.id, type: "Class" }); saveDraft(); show("wizard"); }
    else show("class", { cid: nc.id });
  };
  return `<button class="link" data-a="${on(back)}">← Back</button><h1>${c ? "Edit class" : "Add a class"}</h1>
    <label class="f">Semester</label><div class="addrow" style="grid-template-columns:minmax(0,1fr) auto"><select id="csem">${sems.map((x) => opt(x.id, x.name, cur && x.id === cur.id)).join("")}</select>
      <button class="btn sm ghost" data-a="${on(() => show("semester_form", { returnTo: "class_form" }))}">+ New semester</button></div>
    <div class="addrow" style="grid-template-columns:110px minmax(0,1fr) 80px"><div><label class="f">Code</label><input id="cc" type="text" value="${esc(c ? c.code || "" : "")}" placeholder="CSC 101" autocapitalize="characters"></div>
      <div><label class="f">Class name</label><input id="cn" type="text" value="${esc(c ? c.name : "")}" placeholder="Intro to Programming" ${TA}></div>
      <div><label class="f">Credits</label><input id="cr" type="text" inputmode="decimal" value="${c && c.credits ? B.fmtG(c.credits) : ""}" placeholder="3"></div></div>
    <label class="f">Topics from the syllabus, one per line (optional)</label><p class="tiny muted" style="margin:0 0 6px">Each line becomes a checkbox you tick off as you cover it in class.</p>
    <textarea id="ct" rows="8" ${TA}>${esc(c ? c.topics.map((t) => t.text).join("\n") : "")}</textarea><div class="err" id="cerr"></div>
    <div class="row-top">${c ? `<button class="btn ghost" data-a="${on((el) => { el.dataset.orig = "Delete"; confirmBtn(el, "Tap again to delete", () => { store.deleteClass(cid); show("classes", { sid: c.semester_id }); }); })}">Delete</button>` : ""}
      <span class="grow"></span><button class="btn purple" data-a="${on(save)}">Save class</button></div>`;
};

// ----- the vault -----
function milestones() {
  const out = [];
  const logs = store.data.logs.slice().sort((a, b) => B.cmp(a.when, b.when));
  if (logs.length) {
    out.push([logs[0].when.slice(0, 10), "First log: " + logs[0].title, C.cyan]);
    for (const n of [10, 25, 50, 100, 250]) if (logs.length >= n) out.push([logs[n - 1].when.slice(0, 10), `${n}th log written`, C.cyan]);
  }
  for (const p of store.projects) { const a = p.activity.find((a) => a.text.endsWith("→ Done") || a.text === "All steps complete"); if (a) out.push([a.at.slice(0, 10), `Finished project: ${p.name}`, C.green]); }
  for (const c of store.data.classes) { const a = c.activity.find((a) => a.text.endsWith("→ Completed")); if (a) out.push([a.at.slice(0, 10), `Completed ${store.classLabel(c)}${c.grade ? ` (${c.grade})` : ""}`, C.purple]); }
  const bought = B.sum(store.projects.map((p) => store.buyList(p).filter((it) => it.bought).length));
  if (bought) out.push([B.isoDate(new Date()), `${bought} parts and tools bought for projects`, C.amber]);
  return out.sort((a, b) => B.cmp(b[0], a[0]) || B.cmp(b[1], a[1]));
}
function longestStreak(dates) {
  const weeks = [...new Set(dates.map((d) => B.isoDate(B.weekStart(d))))].sort();
  let best = 0, run = 0, prev = null;
  for (const w of weeks) { run = prev && B.daysBetween(B.parseISO(prev), B.parseISO(w)) === 7 ? run + 1 : 1; best = Math.max(best, run); prev = w; }
  return best;
}
function drawChart(fig, hwk) {
  const W = fig.clientWidth || 320, H = fig.clientHeight || 130;
  const top = Math.max(...hwk.map(([, r]) => B.sum(Object.values(r))), 1);
  const n = hwk.length, slot = W / n, bw = slot * 0.56, base = H - 18;
  let s = `<line x1="0" y1="${base}" x2="${W}" y2="${base}" stroke="#0E3A47"/>`;
  hwk.forEach(([wk, r], i) => {
    const x0 = i * slot + (slot - bw) / 2; let y = base;
    for (const t of ["Class", "Project", "Other"]) {
      const hh = (r[t] || 0) / top * (base - 18);
      if (hh > 0.5) { s += `<rect x="${x0.toFixed(1)}" y="${(y - hh).toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}" fill="${TYPE_COLOR[t]}" style="transform-origin:center ${base}px;animation:grow .9s both;animation-delay:${i * 40}ms;transform-box:view-box"/>`; y -= hh; }
    }
    const tot = B.sum(Object.values(r));
    if (tot) s += `<text x="${(x0 + bw / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle" fill="${C.ink}" font-size="10" font-family="var(--mono)">${B.fmtG(tot)}</text>`;
    if (W > 420 ? i % 2 === (n - 1) % 2 : i % 3 === (n - 1) % 3) s += `<text x="${(x0 + bw / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle" fill="${C.muted}" font-size="10" font-family="var(--mono)">${B.monDay(wk)}</text>`;
  });
  if (!hwk.some(([, r]) => B.sum(Object.values(r)))) s += `<text x="${W / 2}" y="${base / 2}" text-anchor="middle" fill="${C.muted}" font-size="11" font-family="var(--mono)">Add hours on the Built page of a log</text>`;
  fig.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${s}</svg>`;
}
let chartRO = null;
SCREENS.vault = ({ q }) => {
  const logs = store.logs;
  const days = logs.map((e) => B.parseISO(e.when));
  const [gpa] = store.gpa();
  const doneP = store.projects.filter((p) => p.status === "Done").length;
  const topics = B.sum(store.data.classes.map((c) => c.topics.filter((t) => t.done).length));
  const steps = B.sum(store.projects.map((p) => p.steps.filter((s) => s.done).length));
  const th = store.hours();
  const tiles = [[logs.length, "logs", C.cyan], [th, "hours", C.amber], [Math.floor(store.creditsEarned()), "credits earned", C.purple],
    [gpa !== null ? gpa.toFixed(2) : "—", "GPA", C.purple], [doneP, "projects done", C.green], [topics + steps, "topics + steps", C.amber]];
  const hwk = store.hoursByWeek(12);
  const thisH = B.sum(Object.values(hwk[11][1])), avg = B.sum(hwk.map(([, r]) => B.sum(Object.values(r)))) / 12;
  AFTER.push((root) => {
    const fig = $("#hfig", root); if (!fig) return;
    drawChart(fig, hwk);
    if (chartRO) chartRO.disconnect();
    if (window.ResizeObserver) { chartRO = new ResizeObserver(() => fig.isConnected && drawChart(fig, hwk)); chartRO.observe(fig); }
    fillFeed(q || "");
  });
  let journey = "";
  if (!store.semesters.length && !store.projects.length) journey += `<p class="list-empty">Your journey starts with your first semester or project.</p>`;
  for (const x of store.semesters.slice().reverse()) {
    const prog = store.semesterProgress(x);
    const tag = prog === null ? "" : prog >= 1 ? " · done" : prog <= 0 ? " · upcoming" : ` · ${Math.round(prog * 100)}%`;
    journey += `<div class="actline" style="color:${C.purple};font-weight:700;cursor:pointer" data-a="${on(() => show("classes", { sid: x.id }))}">◆ ${esc(x.name.toUpperCase())}${tag}</div>`;
    for (const c of store.classesIn(x.id)) {
      const n = c.topics.length, d = c.topics.filter((t) => t.done).length;
      const mark = { Completed: "✓", Dropped: "✕" }[c.status] || "▸";
      journey += `<div class="actline" style="padding-left:14px;cursor:pointer;color:${c.status === "Dropped" ? C.muted : C.ink}" data-a="${on(() => show("class", { cid: c.id }))}">${mark} ${esc(store.classLabel(c))}${c.grade ? "  " + esc(c.grade) : ""}${n ? `  (${d}/${n} topics)` : ""}</div>`;
    }
  }
  if (store.projects.length) {
    journey += `<div class="actline" style="color:${C.green};font-weight:700;cursor:pointer" data-a="${on(() => show("projects"))}">◆ PROJECTS</div>`;
    for (const p of store.projects) journey += `<div class="actline" style="padding-left:14px;cursor:pointer" data-a="${on(() => show("project", { pid: p.id }))}">${{ Done: "✓", Paused: "‖" }[p.status] || "▸"} ${esc(p.name)}  (${p.steps.filter((s) => s.done).length}/${p.steps.length} steps)</div>`;
  }
  const ms = milestones();
  if (ms.length) {
    journey += `<div class="actline" style="color:${C.amber};font-weight:700">◆ MILESTONES</div>`;
    journey += ms.map(([d, t, col]) => `<div class="actline" style="padding-left:14px;color:${col}"><small>${esc(B.dayText(d))}</small>${esc(t)}</div>`).join("");
    journey += `<div class="actline" style="padding-left:14px;color:${C.amber}">Longest streak: ${longestStreak(days)} weeks in a row</div>`;
  }
  return `<h1>The Vault</h1><p class="muted small" style="margin:0 0 10px">Everything you've built, learned and finished, in one place.</p>
    <div class="tiles">${tiles.map(([v, l, c]) => `<div class="tile"><b style="color:${c}" ${typeof v === "number" ? `data-count="${v}"` : ""}>${typeof v === "number" ? 0 : esc(v)}</b><span>${l}</span></div>`).join("")}</div>
    ${sec("HOURS PER WEEK", C.amber)}<div class="tiny muted">this week ${B.fmtG(thisH)} h · 12-week average ${avg.toFixed(1)} h · ${new Set(days.map((d) => B.isoDate(B.weekStart(d)))).size} weeks logged
      <span style="float:right"><span style="color:${C.purple}">■ classes</span> <span style="color:${C.green}">■ projects</span> <span style="color:${C.grey}">■ other</span></span></div>
    <div class="fig" id="hfig"></div>
    <div class="cols even"><div>${sec("JOURNEY", C.amber)}${journey}</div>
      <div>${sec("WHAT I'VE LEARNED", C.cyan)}<input type="search" id="vq" placeholder="search what you've learned" value="${esc(q || "")}" data-i="${on((el) => fillFeed(el.value))}" autocorrect="off" autocapitalize="off">
      <div id="feed"></div></div></div>`;
};
function fillFeed(text) {
  const box = $("#feed"); if (!box) return;
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  let out = "", n = 0;
  for (const e of store.logs) {
    const body = (e.learned || "").trim(); if (!body) continue;
    const hay = (body + " " + e.title + " " + store.tag(e)).toLowerCase();
    if (words.length && !words.every((w) => hay.includes(w))) continue;
    const d = B.parseISO(e.when);
    out += `<div class="actline" style="border-left:3px solid ${TYPE_COLOR[e.type]};padding-left:10px"><small>${esc(B.monDay(d))}, ${d.getFullYear()} · ${esc(store.tag(e))}</small><span style="white-space:pre-wrap">${esc(body)}</span></div>`;
    if (++n >= 60) break;
  }
  box.innerHTML = out || `<p class="list-empty">${words.length ? "No matches." : "Your learning shows up here as you log."}</p>`;
}

// ----- history -----
SCREENS.history = ({ filter, lid }) => {
  filter = filter || "All";
  const logs = store.logs.filter((e) => filter === "All" || e.type === filter);
  const wide = matchMedia("(min-width:1000px)").matches;
  let list = "", year = null;
  logs.forEach((e, i) => {
    const t = B.parseISO(e.when);
    if (t.getFullYear() !== year) { year = t.getFullYear(); list += sec(String(year), C.muted); }
    list += orow({ color: TYPE_COLOR[e.type], title: e.title, right: B.hoursText(e.hours), sub: `${B.monDay(t)} · ${store.tag(e)}`,
      open: () => wide ? show("history", { filter, lid: e.id }) : show("log", { lid: e.id }) }, Math.min(i, 12));
  });
  const head = `<div class="row-top"><h1 class="grow">History</h1><button class="btn sm ghost" data-a="${on(() => show("settings"))}">⚙ Settings</button></div>
    <div class="seg" style="margin-bottom:6px">${["All", ...B.TYPES].map((t) => `<button class="${filter === t ? "on" : ""}" data-a="${on(() => show("history", { filter: t }))}">${t}</button>`).join("")}</div>`;
  if (!logs.length) return head + `<p class="list-empty">No logs here yet.</p>`;
  if (!wide) return head + list;
  const sel = store.log(lid) || logs[0];
  return head + `<div class="cols" style="grid-template-columns:minmax(0,2fr) minmax(0,3fr)"><div>${list}</div><div style="padding-top:20px">${logDetail(sel, filter)}</div></div>`;
};
function logDetail(e, filter) {
  const edit = () => {
    if (S.wiz && !S.wiz.edit_id && (S.wiz.title || B.TEXT_STEPS.some(([k]) => S.wiz[k]))) return toast("Finish or discard your unfinished log first (Home, then Continue draft).", C.amber);
    S.wiz = wizFromLog(e); saveDraft(); show("wizard");
  };
  const del = (el) => { el.dataset.orig = "Delete log"; confirmBtn(el, "Confirm delete", () => { store.deleteLog(e.id); toast("Log deleted"); show("history", { filter }); }); };
  return `<div class="panel">${renderLog(store.logMarkdown(e))}</div>
    <div class="row-top" style="margin-top:10px">${e.edited ? `<span class="tiny muted">edited ${esc(B.dayText(e.edited.slice(0, 10)))}</span>` : ""}<span class="grow"></span>
      <button class="btn sm ghost" data-a="${on(del)}">Delete log</button><button class="btn sm" data-a="${on(edit)}">Edit log</button></div>
    <p class="tiny muted">Deleting keeps any steps, topics and buy items it ticked off.</p>`;
}
SCREENS.log = ({ lid }) => {
  const e = store.log(lid);
  if (!e) { setTimeout(() => show("history")); return ""; }
  return `<button class="link" data-a="${on(() => show("history"))}">← History</button><div style="height:6px"></div>${logDetail(e)}`;
};

// ----- settings -----
SCREENS.settings = () => {
  const last = cfg.lastSync ? new Date(cfg.lastSync) : null;
  const st = { ok: ["✓ Synced", C.green], busy: ["Syncing…", C.cyan], pending: ["Waiting to sync", C.amber], err: ["Not synced", C.red] }[S.status] || ["", C.muted];
  const pub = `https://github.com/${cfg.owner}/${cfg.pubRepo}`;
  return `<button class="link" data-a="${on(() => show("history"))}">← History</button><h1>Settings</h1>
    ${sec("SYNC", C.green)}<div class="panel"><b style="color:${st[1]}">${st[0]}</b>
      <div class="small muted">${last ? `Last synced ${esc(B.monDay(last))}, ${esc(B.time12(last))}` : "Not synced yet"}</div>
      ${S.status === "err" && S.lastError ? `<p class="small" style="color:${C.red}">${esc(S.lastError)}</p>` : ""}
      <p class="small muted">Private data: ${esc(cfg.owner)}/${esc(cfg.dataRepo)}<br>Public log: <a style="color:${C.cyan}" href="${esc(pub)}" target="_blank" rel="noopener">${esc(cfg.owner)}/${esc(cfg.pubRepo)}</a></p>
      <button class="btn green" data-a="${on(() => sync({ loud: true }))}">Sync now</button></div>
    ${sec("ACCESS", C.cyan)}
    <label class="f">Auto-lock on this device</label><select data-c="${on((el) => { cfg.autolock = +el.value; saveCfg(); toast("Auto-lock saved", C.green); })}">
      ${[[0, "Off"], [1, "1 min"], [5, "5 min"], [10, "10 min"], [15, "15 min"], [30, "30 min"]].map(([v, l]) => opt(v, l, cfg.autolock === v)).join("")}</select>
    <div class="row-top" style="margin-top:12px"><button class="btn" data-a="${on(() => lock("create"))}">Change access code</button></div>
    <p class="tiny muted">Your code works on every device. Changing it here changes it on your Mac too.</p>
    ${sec("THIS DEVICE", C.muted)}
    <div class="row-top"><button class="btn ghost" data-a="${on(() => location.reload())}">Reload app</button>
      <button class="btn ghost" data-a="${on((el) => { el.dataset.orig = "Sign out of GitHub"; confirmBtn(el, "Tap again to sign out", signOut); })}">Sign out of GitHub</button></div>
    <p class="tiny muted">Signing out removes the token and the copy of your data from this device. Everything stays safe on GitHub and your Mac. Build Log ${VERSION}.</p>`;
};
function signOut() {
  ["cfg", "data", "base", "profile", "pubDigest", "pendingMsg", "draft"].forEach(LS.del);
  location.reload();
}

// ---------- lock screen ----------
const PROMPTS = { name: "IDENTIFY USER: TYPE YOUR NAME", create: "CREATE AN ACCESS CODE", confirm: "CONFIRM ACCESS CODE", unlock: "ENTER ACCESS CODE", granted: "IDENTITY VERIFIED" };
const L = { mode: "unlock", first: null, fails: 0, until: 0, col: C.cyan, a: 0, raf: 0, name: "", t0: 0 };
function lock(mode) {
  if (S.locked) return;
  saveDraft();
  S.locked = true;
  mode = mode || (S.profile.code_hash ? "unlock" : "name");
  if (mode === "create" && !S.profile.name) mode = "name";
  L.name = S.profile.name || ""; L.fails = 0; L.col = C.cyan; L.t0 = performance.now();
  setLockMode(mode);
  $("#lock").classList.add("on");
  $("#lfoot").style.display = mode === "unlock" ? "" : "none";
  const days = store.data.logs.map((e) => B.parseISO(e.when));
  const active = store.projects.filter((p) => p.status === "Active").length;
  const boot = ["> INITIALIZING BUILD LOG CORE v2.0", "> LOADING PROJECT DATA ............ OK",
    `> ${active} ACTIVE PROJECT${active !== 1 ? "S" : ""} · ${B.weekStreak(days)} WEEK STREAK`,
    "> GITHUB LINK ............ " + (cfg.token ? "READY" : "NOT SET"), mode === "unlock" ? "> AWAITING ACCESS CODE" : "> NEW USER SETUP"];
  const ds = store.dueSoon(3);
  const nxt = ds.length ? `> NEXT: ${(ds[0][0].code || ds[0][0].name)} · ${ds[0][1].title} · ${B.dueText(ds[0][1].due)[0]}` : "";
  typeBoot(boot.concat(nxt ? [nxt] : []).join("\n"));
  cancelAnimationFrame(L.raf); drawLock();
  setTimeout(() => $("#lin").focus(), 350);
}
function typeBoot(text) { const el = $("#boot"); let i = 0; const t = () => { if (!S.locked) return; i += 3; el.textContent = text.slice(0, i); if (i < text.length) setTimeout(t, 14); }; t(); }
function setLockMode(m) {
  L.mode = m; const inp = $("#lin");
  inp.type = m === "name" ? "text" : "password"; inp.value = "";
  inp.setAttribute("inputmode", m === "name" ? "text" : "text");
  inp.style.letterSpacing = m === "name" ? "1px" : "4px";
  $("#lprompt").textContent = PROMPTS[m];
}
function lmsg(text, col) { const m = $("#lmsg"); m.textContent = text; m.style.color = col || C.mid; }
function deny(text) { L.col = C.red; lmsg(text, C.red); setTimeout(() => { L.col = C.cyan; }, 700); }
function grant(nm) {
  L.mode = "granted"; L.col = C.green; $("#lprompt").textContent = PROMPTS.granted;
  const h = new Date().getHours();
  lmsg(`ACCESS GRANTED · GOOD ${h < 12 ? "MORNING" : h < 17 ? "AFTERNOON" : "EVENING"}, ${(nm || "operator").toUpperCase()}`, C.green);
  $("#lin").blur();
  setTimeout(() => { $("#lock").classList.remove("on"); S.locked = false; S.lastAct = Date.now(); cancelAnimationFrame(L.raf); render(); sync(); }, 1100);
}
$("#lform").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const v = $("#lin").value, m = L.mode;
  if (m === "granted") return;
  if (m === "name") {
    if (!v.trim()) return deny("NAME REQUIRED");
    L.name = v.trim().slice(0, 30); setLockMode("create"); lmsg(`HELLO, ${L.name.toUpperCase()}. CHOOSE A CODE (4+ CHARACTERS)`);
  } else if (m === "create") {
    if (v.length < 4) { $("#lin").value = ""; return deny("USE AT LEAST 4 CHARACTERS"); }
    L.first = v; setLockMode("confirm"); lmsg("TYPE IT ONE MORE TIME");
  } else if (m === "confirm") {
    if (v !== L.first) { setLockMode("create"); return deny("CODES DIDN'T MATCH · START AGAIN"); }
    lmsg("SECURING…");
    const [salt, digest] = await hashCode(v);
    S.profile = { name: L.name, code_salt: salt, code_hash: digest, changed: B.isoSec(new Date()) };
    LS.set("profile", S.profile);
    grant(L.name);
  } else {
    const left = L.until - Date.now();
    if (left > 0) { $("#lin").value = ""; return deny(`LOCKED · TRY AGAIN IN ${Math.ceil(left / 1000)}s`); }
    lmsg("CHECKING…");
    if (await checkCode(v)) return grant(S.profile.name);
    L.fails++; $("#lin").value = "";
    if (L.fails >= 5) { L.fails = 0; L.until = Date.now() + 30000; return deny("TOO MANY TRIES · LOCKED FOR 30s"); }
    deny(`ACCESS DENIED · ${5 - L.fails} TR${5 - L.fails > 1 ? "IES" : "Y"} LEFT`);
  }
});
function drawLock() {
  const cv = $("#lockcv"), dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const el = (performance.now() - L.t0) / 1000, sp = L.mode === "granted" ? 6 : 1;
  L.a += 0.9 * sp;
  const cx = W / 2, cy = H * 0.36, R = Math.min(W * 0.26, H * 0.17), col = L.col;
  g.strokeStyle = "#0A1824"; g.lineWidth = 1;
  for (let x = 0; x < W; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 0; y < H; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  const sy = (el * 90) % (H + 60) - 30; g.strokeStyle = C.dim; g.lineWidth = 2; g.beginPath(); g.moveTo(0, sy); g.lineTo(W, sy); g.stroke();
  g.strokeStyle = C.dim; g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, R * 1.32, 0, 7); g.stroke();
  for (let k = 0; k < 72; k++) {
    const a = (k * 5 + L.a * 0.25) * Math.PI / 180, major = k % 6 === 0, r1 = R * (major ? 1.16 : 1.21);
    g.strokeStyle = major ? col : C.mid; g.lineWidth = major ? 2 : 1;
    g.beginPath(); g.moveTo(cx + r1 * Math.cos(a), cy + r1 * Math.sin(a)); g.lineTo(cx + R * 1.26 * Math.cos(a), cy + R * 1.26 * Math.sin(a)); g.stroke();
  }
  const ring = (r, count, ext, start, w, c, glow = true) => {
    for (let k = 0; k < count; k++) {
      const s = (start + k * 360 / count) * Math.PI / 180, e = s + ext * Math.PI / 180;
      if (glow) { g.strokeStyle = c === C.cyan ? C.dim : c; g.globalAlpha = 0.35; g.lineWidth = w + 6; g.beginPath(); g.arc(cx, cy, r, s, e); g.stroke(); g.globalAlpha = 1; }
      g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(cx, cy, r, s, e); g.stroke();
    }
  };
  ring(R * 1.04, 3, 78, -L.a, 3, col); ring(R * 0.86, 2, 125, L.a * 1.6, 6, col); ring(R * 0.72, 6, 22, -L.a * 0.7, 2, C.mid, false);
  g.strokeStyle = C.dim; g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, R * 0.56, 0, 7); g.stroke();
  const now = new Date();
  g.fillStyle = col; g.textAlign = "center"; g.font = `700 ${Math.round(R * 0.34)}px ui-monospace,Menlo,monospace`;
  g.fillText(`${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`, cx, cy + R * 0.06);
  g.fillStyle = C.muted; g.font = `700 ${Math.max(9, Math.round(R * 0.1))}px ui-monospace,Menlo,monospace`;
  g.fillText(`${B.DAY[B.wd(now)]} ${B.monDay(now)}`.toUpperCase(), cx, cy + R * 0.26);
  const br = (x, y, dx, dy) => { g.strokeStyle = C.mid; g.lineWidth = 2; g.beginPath(); g.moveTo(x + dx * 22, y); g.lineTo(x, y); g.lineTo(x, y + dy * 22); g.stroke(); };
  const m = 14; br(m, H - m - 60, 1, -1); br(W - m, H - m - 60, -1, -1); br(W - m, m + 90, -1, 1); br(m, m + 90, 1, 1);
  if (S.locked) L.raf = requestAnimationFrame(drawLock);
}

// ---------- first-time setup on this device ----------
function showSetup(errText) {
  const el = $("#setup"); el.classList.add("on");
  el.innerHTML = `<div class="box"><div style="color:${C.cyan};font-weight:700;font-size:20px">◢ BUILD LOG</div>
    <h1 style="margin-top:18px">Link this device</h1>
    <p class="small muted">Build Log syncs your iPhone, iPad and Mac through your GitHub repos. Sign in once with a token made just for this device.</p>
    <ol><li>On github.com: your picture → Settings → Developer settings → Personal access tokens → <b>Fine-grained tokens</b> → Generate new token.
      <li>Name it (like "Build Log iPhone"). Repository access: <b>Only select repositories</b> → <b>build-log</b> and <b>build-log-data</b>.
      <li>Permissions → Repository → <b>Contents: Read and write</b>. Generate, then copy it.</ol>
    <p class="small"><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Open the token page ↗</a></p>
    <form id="sform" autocomplete="off">
      <label class="f">GitHub username</label><input id="su" type="text" value="${esc(cfg.owner)}" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="dr3am300">
      <label class="f">Token</label><input id="st" type="password" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="github_pat_…">
      <details><summary>Repo names (only if you changed them)</summary>
        <label class="f">Private data repo</label><input id="sd" type="text" value="${esc(cfg.dataRepo)}" autocapitalize="off" autocorrect="off">
        <label class="f">Public log repo</label><input id="sp" type="text" value="${esc(cfg.pubRepo)}" autocapitalize="off" autocorrect="off"></details>
      <div class="err" id="serr">${esc(errText || "")}</div>
      <button class="btn wide" type="submit">Connect</button></form>
    <p class="tiny muted" style="margin-top:16px">The token is kept only on this device and only reaches your two build-log repos. Revoke it on GitHub any time.</p></div>`;
  $("#sform").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const err = $("#serr");
    cfg.owner = $("#su").value.trim().replace(/^@/, ""); cfg.token = $("#st").value.trim();
    cfg.dataRepo = $("#sd").value.trim() || "build-log-data"; cfg.pubRepo = $("#sp").value.trim() || "build-log";
    if (!cfg.owner || !cfg.token) { err.textContent = "Type your username and paste the token."; return; }
    err.style.color = C.cyan; err.textContent = "Connecting…";
    try {
      await GH.call(`/repos/${cfg.owner}/${cfg.dataRepo}`);
      await GH.call(`/repos/${cfg.owner}/${cfg.pubRepo}`);
    } catch (e) {
      err.style.color = C.amber;
      err.textContent = e.status === 401 ? "GitHub didn't accept that token. Copy it again." :
        e.status === 404 ? `Can't see ${cfg.owner}/${cfg.dataRepo} and ${cfg.pubRepo}. Check the username, and that the token includes both repos.` :
        "Couldn't reach GitHub. Check your connection.";
      cfg.token = ""; return;
    }
    saveCfg();
    err.textContent = "Downloading your data…";
    S.base = B.emptyData();
    await sync();
    el.classList.remove("on");
    render();
    lock();
  });
}

// ---------- clock, auto-lock, start ----------
setInterval(() => {
  const n = new Date();
  $("#clock").textContent = [n.getHours(), n.getMinutes(), n.getSeconds()].map((x) => String(x).padStart(2, "0")).join(":");
  if (!S.locked && cfg.autolock && S.profile.code_hash && Date.now() - S.lastAct > cfg.autolock * 60000) { lock(); toast("Locked after a while with no activity"); }
}, 1000);
["pointerdown", "keydown", "scroll", "touchstart"].forEach((t) => addEventListener(t, () => { S.lastAct = Date.now(); }, { passive: true }));
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { saveDraft(); S.hiddenAt = Date.now(); if (S.pendingMsg) sync(); return; }
  if (cfg.autolock && S.profile.code_hash && S.hiddenAt && Date.now() - S.hiddenAt > cfg.autolock * 60000) lock();
  if (Date.now() - (cfg.lastSync || 0) > 15000) sync();
});
addEventListener("online", () => sync());
addEventListener("pagehide", saveDraft);
setInterval(() => { if (!document.hidden && !S.locked) sync(); }, 90000);
$("#lockbtn").addEventListener("click", () => lock());
$("#syncdot").addEventListener("click", () => show("settings"));
addEventListener("resize", () => { if (S.view.name === "history" && !S.locked) render(); });

if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
window.BuildLog = { S, store, cfg, show, sync, lock, render };   // handy for testing
setDot(S.pendingMsg ? "pending" : "ok");
render();
if (!cfg.token) showSetup();
else { lock(); if (S.wiz) toast("Your unfinished log was saved. Press Continue draft to finish it.", C.amber); }
}
