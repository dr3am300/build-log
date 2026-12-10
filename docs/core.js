/* Build Log core: the same data rules as the Mac app (build_log.py), so both devices agree.
   Dates are local time, stored as "YYYY-MM-DD" and "YYYY-MM-DDTHH:MM", exactly like the Mac. */
(function (root) {
  "use strict";
  const TYPES = ["Class", "Project", "Other"];
  const TEXT_STEPS = [
    ["learned", "What have you learned or improved?",
      "Go into detail: what clicked, what got easier, what you understand now that you didn't before."],
    ["built", "What did you build, practice, or work on?",
      "Everything you did: code written, problems solved, parts wired up, hours put in."],
    ["stuck", "What are you stuck on, need to do, or need to buy?",
      "Confusing topics, blockers, unfinished tasks, parts or tools to order."],
    ["next", "What's the plan for next week?",
      "One to three concrete goals you can check off by next Friday."],
  ];
  const GRADES = ["—", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "F", "P", "W"];
  const GRADE_POINTS = { A: 4.0, "A-": 3.7, "B+": 3.3, B: 3.0, "B-": 2.7, "C+": 2.3, C: 2.0,
    "C-": 1.7, "D+": 1.3, D: 1.0, F: 0.0 };
  const CLASS_STATUSES = ["In progress", "Completed", "Dropped"];
  const ASSIGN_KINDS = ["Homework", "Quiz", "Exam", "Lab", "Project", "Paper", "Reading"];
  const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
  const SECTION_TITLES = { learned: "Learned / improved", built: "Built / practiced",
    stuck: "Stuck on / to do / to buy", next: "Plan for next week" };
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTH = ["january", "february", "march", "april", "may", "june", "july", "august",
    "september", "october", "november", "december"];
  const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const DATA_KEYS = ["logs", "projects", "courses", "semesters", "classes"];

  // ---------- dates ----------
  const pad = (n, w = 2) => String(n).padStart(w, "0");
  const wd = (d) => (d.getDay() + 6) % 7;                    // Monday = 0, like Python
  function parseISO(s) {
    if (!s) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(s));
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  }
  const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const isoMin = (d) => `${isoDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const isoSec = (d) => `${isoMin(d)}:${pad(d.getSeconds())}`;
  const dateOnly = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const today = () => dateOnly(new Date());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const dayNum = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5;
  const daysBetween = (a, b) => Math.round(dayNum(b) - dayNum(a));   // b - a
  const weekStart = (d) => addDays(dateOnly(d), -wd(d));
  const time12 = (d) => `${d.getHours() % 12 || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? "AM" : "PM"}`;
  const niceDate = (d) => `${DAY[wd(d)]} ${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  const monDay = (d) => `${MON[d.getMonth()]} ${d.getDate()}`;
  const nowText = (d) => { d = d || new Date(); return `${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} ${time12(d)}`; };
  function dayText(iso) { if (!iso) return ""; const d = parseISO(iso); return `${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; }

  function weekStreak(dates, t) {
    t = t || today();
    const weeks = new Set(dates.map((d) => isoDate(weekStart(d))));
    let monday = weekStart(t);
    if (!weeks.has(isoDate(monday))) monday = addDays(monday, -7);
    let n = 0;
    while (weeks.has(isoDate(monday))) { n++; monday = addDays(monday, -7); }
    return n;
  }

  function monthIdx(word) {
    const w = word.toLowerCase();
    if (w.length >= 3) { const i = MONTH.findIndex((m) => m === w || m.slice(0, 3) === w); if (i >= 0) return i; }
    return -1;
  }
  function mkDate(y, m, d) {
    const x = new Date(y, m, d);
    return x.getFullYear() === y && x.getMonth() === m && x.getDate() === d ? x : null;
  }
  function parseDay(text) {
    const t = String(text).trim().split(/\s+/).join(" ");
    let m;
    if ((m = /^([A-Za-z]+) (\d{1,2}),? (\d{4})$/.exec(t)) && monthIdx(m[1]) >= 0) return mkDate(+m[3], monthIdx(m[1]), +m[2]);
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(t))) {
      const y = m[3].length === 2 ? (+m[3] < 69 ? 2000 + +m[3] : 1900 + +m[3]) : +m[3];
      return mkDate(y, +m[1] - 1, +m[2]);
    }
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t))) return mkDate(+m[1], +m[2] - 1, +m[3]);
    return null;
  }
  function parseWhen(text) {
    const t = String(text).trim().split(/\s+/).join(" ");
    let m = /^(.+?) (\d{1,2}):(\d{2}) ?([AaPp][Mm])$/.exec(t);
    if (m) {
      const d = parseDay(m[1]); const h = +m[2];
      if (!d || h < 1 || h > 12 || +m[3] > 59) return null;
      d.setHours((h % 12) + (/p/i.test(m[4]) ? 12 : 0), +m[3]);
      return d;
    }
    if ((m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(t))) return parseISO(t);
    const d = parseDay(t);
    return d && /,|\//.test(t) ? d : null;
  }
  function parseDue(text, t) {
    t = t || today();
    const s = String(text).trim().toLowerCase().split(/\s+/).join(" ");
    if (!s) return null;
    if (s === "today" || s === "tonight") return t;
    if (["tomorrow", "tmrw", "tmr"].includes(s)) return addDays(t, 1);
    const nxt = s.startsWith("next ");
    const word = nxt ? s.slice(5) : s;
    for (let i = 0; i < 7; i++) {
      const name = WEEKDAYS[i];
      if (word === name || word === name.slice(0, 3) || word === name.slice(0, 4)) {
        let ahead = ((i - wd(t)) % 7 + 7) % 7;
        if (nxt && ahead === 0) ahead = 7;
        return addDays(t, ahead);
      }
    }
    const d = parseDay(text);
    if (d) return d;
    const raw = String(text).trim().split(/\s+/).join(" ");
    let m, mo = -1, dy = 0;
    if ((m = /^([A-Za-z]+) (\d{1,2})$/.exec(raw)) && monthIdx(m[1]) >= 0) { mo = monthIdx(m[1]); dy = +m[2]; }
    else if ((m = /^(\d{1,2})\/(\d{1,2})$/.exec(raw))) { mo = +m[1] - 1; dy = +m[2]; }
    if (mo < 0) return null;
    let x = mkDate(t.getFullYear(), mo, dy);
    if (!x) return null;
    if (x < addDays(t, -60)) x = mkDate(t.getFullYear() + 1, mo, dy);
    return x;
  }
  function dueText(iso, t) {
    t = t || today();
    const d = parseISO(iso);
    const n = daysBetween(t, d);
    if (n < 0) return [`OVERDUE · ${monDay(d)}`, "overdue"];
    if (n === 0) return ["DUE TODAY", "soon"];
    if (n === 1) return ["DUE TOMORROW", "soon"];
    if (n <= 6) return [`DUE ${DAY[wd(d)]} ${monDay(d)}`.toUpperCase(), "week"];
    return [`DUE ${monDay(d)}`.toUpperCase(), "later"];
  }

  // ---------- numbers ----------
  function fmtG(x) {             // Python's f"{x:g}"
    x = Number(x) || 0;
    if (x === 0) return "0";
    return String(Number(x.toPrecision(6)));
  }
  const hoursText = (h) => (h ? `${fmtG(h)} h` : "");
  function money(v) {
    if (v === null || v === undefined) return "";
    const s = Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return ("$" + s).replace(".00", "");
  }
  function parsePrice(text) {
    const t = String(text || "").trim().replace(/\$/g, "").replace(/,/g, "");
    if (!t) return null;
    if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) throw new Error("not a number");
    return Math.round(parseFloat(t) * 100) / 100;
  }
  const itemText = (it) => it.text + (it.price !== null && it.price !== undefined ? ` (${money(it.price)})` : "");
  const round2 = (x) => Math.round(x * 100) / 100;
  const sum = (a) => a.reduce((s, x) => s + x, 0);
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  // ---------- merging (same rules as merge3 in build_log.py) ----------
  function eq(a, b) {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (!eq(a[i], b[i])) return false; return true; }
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) if (!Object.prototype.hasOwnProperty.call(b, k) || !eq(a[k], b[k])) return false;
    return true;
  }
  const isObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
  function sortedJSON(x) {
    if (Array.isArray(x)) return "[" + x.map(sortedJSON).join(", ") + "]";
    if (isObj(x)) return "{" + Object.keys(x).sort().map((k) => JSON.stringify(k) + ": " + sortedJSON(x[k])).join(", ") + "}";
    return JSON.stringify(x);
  }
  function itemKey(it) {
    if (isObj(it)) {
      if ("id" in it) return "id\u0000" + String(it.id);
      if ("at" in it && "text" in it) return "at\u0000" + String(it.at) + "\u0000" + String(it.text);
      if ("text" in it) return "text\u0000" + String(it.text);
      if ("title" in it) return "title\u0000" + String(it.title);
    }
    return "json\u0000" + sortedJSON(it);
  }
  function keyed(items) {
    const out = new Map(), seen = new Map();
    for (const it of items) { const k = itemKey(it); const n = seen.get(k) || 0; seen.set(k, n + 1); out.set(k + "\u0001" + n, it); }
    return out;
  }
  function mergeList(b, l, r) {
    b = Array.isArray(b) ? b : [];
    const every = b.concat(l, r);
    if (every.length && every.every(isObj)) {
      const B = keyed(b), L = keyed(l), R = keyed(r);
      const order = [...R.keys()];
      const lk = [...L.keys()];
      lk.forEach((k, i) => {
        if (R.has(k)) return;
        let prev = null;
        for (let j = i - 1; j >= 0; j--) if (order.includes(lk[j])) { prev = lk[j]; break; }
        order.splice(prev !== null ? order.indexOf(prev) + 1 : 0, 0, k);
      });
      const out = [];
      for (const k of order) { const v = merge3(B.get(k), L.get(k), R.get(k)); if (v !== undefined) out.push(v); }
      if (out.length && out.every((x) => isObj(x) && "at" in x)) {
        out.sort((x, y) => cmp(String(y.at), String(x.at)));        // activity: newest first
      }
      return out;
    }
    if (every.every((x) => x === null || typeof x !== "object")) {
      const out = r.filter((x) => !(b.includes(x) && !l.includes(x)));
      for (const x of l) if (!r.includes(x) && !b.includes(x) && !out.includes(x)) out.push(x);
      return out;
    }
    return l;
  }
  function merge3(b, l, r) {         // undefined = missing
    if (eq(l, r)) return l;
    if (l === undefined) return eq(r, b) ? undefined : r;
    if (r === undefined) return eq(l, b) ? undefined : l;
    if (eq(l, b)) return r;
    if (eq(r, b)) return l;
    if (isObj(l) && isObj(r)) {
      const bb = isObj(b) ? b : {};
      const out = {};
      for (const k of Object.keys(r).concat(Object.keys(l).filter((k) => !(k in r)))) {
        const v = merge3(bb[k], l[k], r[k]);
        if (v !== undefined) out[k] = v;
      }
      return out;
    }
    if (Array.isArray(l) && Array.isArray(r)) return mergeList(b, l, r);
    return l;
  }
  const emptyData = () => ({ logs: [], projects: [], courses: [], semesters: [], classes: [] });
  function normalizeData(d) {
    d = isObj(d) ? d : {};
    const out = {};
    for (const k of DATA_KEYS) out[k] = Array.isArray(d[k]) ? d[k].slice() : [];
    return out;
  }
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const mergeData = (base, local, remote) =>
    normalizeData(merge3(normalizeData(clone(base)), normalizeData(clone(local)), normalizeData(clone(remote))));
  function mergeProfile(local, remote) {
    local = local || {}; remote = remote || {};
    if (!remote.code_hash) return local;
    if (!local.code_hash) return remote;
    return String(local.changed || "") > String(remote.changed || "") ? local : remote;
  }

  // ---------- the store (same methods as the Mac's Store) ----------
  let idSeq = 0;
  function newId(prefix) {
    const d = new Date();
    const micro = pad(d.getMilliseconds(), 3) + pad((Math.floor(Math.random() * 900) + (idSeq++ % 100)) % 1000, 3);
    return `${prefix}${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${micro}`;
  }

  class Store {
    constructor(data, onChange) { this.data = normalizeData(data); this.onChange = onChange || null; }
    save(msg) { if (this.onChange) this.onChange(msg); }
    get projects() { return this.data.projects; }
    project(pid) { return pid ? this.projects.find((p) => p.id === pid) || null : null; }
    _activity(x, text) { x.activity = x.activity || []; x.activity.unshift({ at: isoMin(new Date()), text }); }

    addProject(name, desc, steps) {
      const p = { id: newId("p"), name: name.trim(), desc: desc.trim(), status: "Active",
        created: isoDate(new Date()), steps: steps.map((s) => ({ text: s, done: false, done_at: null })), activity: [] };
      this._activity(p, `Project created with ${steps.length} steps`);
      this.projects.push(p);
      this.save(`New project: ${p.name}`);
      return p;
    }
    updateProject(pid, name, desc, steps) {
      const p = this.project(pid);
      const old = new Map(p.steps.map((s) => [s.text, s]));
      p.steps = steps.map((s) => old.get(s) || { text: s, done: false, done_at: null });
      const changes = [];
      if (name.trim() !== p.name) changes.push(`renamed from '${p.name}'`);
      const added = steps.filter((s) => !old.has(s));
      const removed = [...old.keys()].filter((s) => !steps.includes(s));
      if (added.length) changes.push(`added ${added.length} step${added.length > 1 ? "s" : ""}`);
      if (removed.length) changes.push(`removed ${removed.length} step${removed.length > 1 ? "s" : ""}`);
      if (desc.trim() !== p.desc) changes.push("updated description");
      p.name = name.trim(); p.desc = desc.trim();
      if (changes.length) this._activity(p, "Edited: " + changes.join(", "));
      this.save(`Edit project: ${p.name}`);
    }
    setStep(pid, idx, done, note) {
      const p = this.project(pid); const s = p.steps[idx];
      if (s.done === done) return;
      s.done = done; s.done_at = done ? isoDate(new Date()) : null;
      this._activity(p, (done ? "Completed step: " : "Reopened step: ") + s.text + (note ? ` (${note})` : ""));
      if (done && p.steps.every((x) => x.done) && p.status !== "Done") this._activity(p, "All steps complete");
      this.save(`${p.name}: ${done ? "done" : "reopened"} ${s.text}`);
    }
    setStatus(pid, status) {
      const p = this.project(pid);
      if (p.status !== status) { this._activity(p, `Status: ${p.status} → ${status}`); p.status = status; this.save(`${p.name}: ${status}`); }
    }
    deleteProject(pid) { this.data.projects = this.projects.filter((p) => p.id !== pid); this.save("Delete project"); }

    get semesters() {
      return this.data.semesters.slice().sort((a, b) => cmp(a.start || "9999", b.start || "9999") || cmp(a.name, b.name));
    }
    semester(sid) { return sid ? this.data.semesters.find((x) => x.id === sid) || null : null; }
    currentSemester(t) {
      const ts = isoDate(t || today());
      const sems = this.semesters;
      for (const x of sems) if (x.start && x.end && x.start <= ts && ts <= x.end) return x;
      const started = sems.filter((x) => x.start && x.start <= ts);
      const upcoming = sems.filter((x) => x.start && x.start > ts);
      if (upcoming.length) return !started.length || (started[started.length - 1].end || "") < ts ? upcoming[0] : started[started.length - 1];
      return started.length ? started[started.length - 1] : (sems.length ? sems[sems.length - 1] : null);
    }
    saveSemester(sid, name, school, start, end) {
      let x;
      if (sid) x = this.semester(sid); else { x = { id: newId("s") }; this.data.semesters.push(x); }
      Object.assign(x, { name: name.trim(), school: school.trim(), start, end });
      this.save(`Semester: ${x.name}`);
      return x;
    }
    deleteSemester(sid) { this.data.semesters = this.data.semesters.filter((x) => x.id !== sid); this.save("Delete semester"); }
    semesterProgress(x, t) {
      if (!(x && x.start && x.end)) return null;
      const a = parseISO(x.start), b = parseISO(x.end), tt = t || today();
      if (b <= a) return null;
      return Math.min(Math.max(daysBetween(a, tt) / daysBetween(a, b), 0), 1);
    }

    classesIn(sid) { return this.data.classes.filter((c) => c.semester_id === sid); }
    klass(cid) { return cid ? this.data.classes.find((c) => c.id === cid) || null : null; }
    classLabel(c) { return c.code ? `${c.code} ${c.name}`.trim() : c.name; }
    saveClass(cid, semId, code, name, credits, topics) {
      let c;
      if (cid) {
        c = this.klass(cid);
        const old = new Map(c.topics.map((t) => [t.text, t]));
        const added = topics.filter((t) => !old.has(t));
        c.topics = topics.map((t) => old.get(t) || { text: t, done: false, done_at: null });
        const changes = [];
        if (added.length) changes.push(`added ${added.length} topic${added.length > 1 ? "s" : ""}`);
        if (c.semester_id !== semId) changes.push("moved semester");
        Object.assign(c, { semester_id: semId, code: code.trim(), name: name.trim(), credits });
        this._activity(c, "Edited" + (changes.length ? ": " + changes.join(", ") : ""));
      } else {
        c = { id: newId("c"), semester_id: semId, code: code.trim(), name: name.trim(), credits,
          status: "In progress", grade: "", topics: topics.map((t) => ({ text: t, done: false, done_at: null })), activity: [] };
        this._activity(c, "Class added" + (topics.length ? ` with ${topics.length} topics` : ""));
        this.data.classes.push(c);
      }
      this.save(`Class: ${this.classLabel(c)}`);
      return c;
    }
    setTopic(cid, idx, done, save = true) {
      const c = this.klass(cid); const t = c.topics[idx];
      if (t.done === done) return;
      t.done = done; t.done_at = done ? isoDate(new Date()) : null;
      this._activity(c, (done ? "Covered: " : "Reopened topic: ") + t.text);
      if (save) this.save(`${this.classLabel(c)}: ${t.text}`);
    }
    setClassStatus(cid, status) {
      const c = this.klass(cid);
      if (c.status !== status) { this._activity(c, `Status: ${c.status} → ${status}`); c.status = status; this.save(`${this.classLabel(c)}: ${status}`); }
    }
    setGrade(cid, grade) {
      const c = this.klass(cid);
      grade = grade === GRADES[0] ? "" : grade;
      if ((c.grade || "") !== grade) { c.grade = grade; this._activity(c, grade ? `Final grade: ${grade}` : "Grade cleared"); this.save("Update grade"); }
    }
    deleteClass(cid) { this.data.classes = this.data.classes.filter((c) => c.id !== cid); this.save("Delete class"); }
    assignments(c) { if (!c.assignments) c.assignments = []; return c.assignments; }
    assignment(c, aid) { return this.assignments(c).find((a) => a.id === aid) || null; }
    addAssignment(cid, title, due, kind, save = true) {
      const c = this.klass(cid);
      const a = { id: newId("a"), title: title.trim(), due, kind, done: false, done_at: null };
      this.assignments(c).push(a);
      this._activity(c, `Added ${kind.toLowerCase()}: ${a.title}` + (due ? ` (due ${dayText(due)})` : ""));
      if (save) this.save(`${this.classLabel(c)}: added ${a.title}`);
      return a;
    }
    setAssignmentDone(cid, aid, done, save = true) {
      const c = this.klass(cid); const a = this.assignment(c, aid);
      if (!a || a.done === done) return;
      a.done = done; a.done_at = done ? isoDate(new Date()) : null;
      this._activity(c, (done ? "Turned in: " : "Reopened: ") + a.title);
      if (save) this.save(`${this.classLabel(c)}: ${done ? "turned in" : "reopened"} ${a.title}`);
    }
    removeAssignment(cid, aid) {
      const c = this.klass(cid); const a = this.assignment(c, aid);
      c.assignments = this.assignments(c).filter((x) => x.id !== aid);
      if (a) this._activity(c, `Removed: ${a.title}`);
      this.save("Remove assignment");
    }
    openAssignments(c) {
      return this.assignments(c).filter((a) => !a.done).sort((x, y) => cmp(x.due || "9999", y.due || "9999") || cmp(x.title, y.title));
    }
    dueSoon(days = 7, t) {
      t = t || today();
      const limit = isoDate(addDays(t, days));
      const out = [];
      for (const c of this.data.classes) if (c.status === "In progress")
        for (const a of this.assignments(c)) if (!a.done && a.due && a.due <= limit) out.push([c, a]);
      return out.sort((x, y) => cmp(x[1].due, y[1].due));
    }
    classLogs(cid) { return this.logs.filter((e) => e.class_id === cid); }
    gpa(classes) {
      classes = classes || this.data.classes;
      let pts = 0, cr = 0;
      for (const c of classes) {
        const g = c.grade || "";
        if (c.status === "Completed" && g in GRADE_POINTS && c.credits) { pts += GRADE_POINTS[g] * c.credits; cr += c.credits; }
      }
      return [cr ? round2(pts / cr) : null, cr];
    }
    creditsEarned() {
      return sum(this.data.classes.filter((c) => c.status === "Completed" && !["F", "W"].includes(c.grade)).map((c) => c.credits || 0));
    }

    buyList(p) { if (!p.buy) p.buy = []; return p.buy; }
    addBuy(pid, text, price = null, save = true) {
      const p = this.project(pid);
      const it = { text: text.trim(), price, bought: false, added: isoDate(new Date()), bought_at: null };
      this.buyList(p).push(it);
      this._activity(p, `Added to buy list: ${itemText(it)}`);
      if (save) this.save(`${p.name}: buy ${it.text}`);
    }
    setBought(pid, idx, bought, save = true) {
      const p = this.project(pid); const items = this.buyList(p);
      if (idx >= items.length || items[idx].bought === bought) return;
      const it = items[idx];
      it.bought = bought; it.bought_at = bought ? isoDate(new Date()) : null;
      this._activity(p, (bought ? "Bought: " : "Back on buy list: ") + itemText(it));
      if (save) this.save(`${p.name}: ${bought ? "bought" : "need"} ${it.text}`);
    }
    removeBuy(pid, idx) {
      const p = this.project(pid); const it = this.buyList(p).splice(idx, 1)[0];
      this._activity(p, `Removed from buy list: ${it.text}`);
      this.save(`${p.name}: removed ${it.text}`);
    }
    buyTotal(p) { return sum(this.buyList(p).filter((it) => !it.bought).map((it) => it.price || 0)); }
    buyOpen(p) { return this.buyList(p).filter((it) => !it.bought); }

    get logs() { return this.data.logs.slice().sort((a, b) => cmp(b.when, a.when)); }
    log(lid) { return lid ? this.data.logs.find((e) => e.id === lid) || null : null; }
    addLog(entry) {
      entry = Object.assign({}, entry, { id: newId("l") });
      this.data.logs.push(entry);
      if (entry.type === "Class" && entry.course && !this.data.courses.includes(entry.course)) this.data.courses.push(entry.course);
      const p = this.project(entry.project_id);
      if (p) {
        for (const idx of entry.step_idx || []) {
          if (idx < p.steps.length && !p.steps[idx].done) {
            p.steps[idx].done = true; p.steps[idx].done_at = entry.when.slice(0, 10);
            this._activity(p, `Completed step: ${p.steps[idx].text}`);
          }
        }
        for (const idx of entry.buy_bought_idx || []) this.setBought(p.id, idx, true, false);
        for (const it of entry.buy_added || []) this.addBuy(p.id, it.text, it.price ?? null, false);
        this._activity(p, `Logged: ${entry.title}`);
      }
      const c = this.klass(entry.class_id);
      if (c) {
        for (const idx of entry.topic_idx || []) if (idx < c.topics.length) this.setTopic(c.id, idx, true, false);
        for (const aid of entry.assign_done_ids || []) this.setAssignmentDone(c.id, aid, true, false);
        for (const a of entry.assign_added || []) this.addAssignment(c.id, a.title, a.due || null, a.kind || "Homework", false);
        this._activity(c, `Logged: ${entry.title}`);
      }
      this.save(`Log: ${entry.title}`);
      return entry;
    }
    updateLog(lid, fields) {
      const e = this.log(lid);
      const keep = {};
      for (const k of ["id", "step_idx", "steps_done", "buy_added", "buy_bought", "buy_bought_idx", "topic_idx",
        "topics_done", "assign_added", "assign_done", "assign_done_ids"]) if (k in e) keep[k] = e[k];
      Object.assign(e, fields, keep);
      e.edited = isoMin(new Date());
      this.save(`Edit log: ${e.title}`);
      return e;
    }
    deleteLog(lid) {
      const e = this.log(lid);
      if (!e) return;
      this.data.logs = this.data.logs.filter((x) => x.id !== lid);
      for (const x of this.data.logs) if (x.related_to === lid) x.related_to = null;
      this.save(`Delete log: ${e.title}`);
    }

    hours(logs) { return round2(sum((logs || this.data.logs).map((e) => e.hours || 0))); }
    hoursByWeek(weeks = 12, t) {
      const monday = weekStart(t || today());
      const out = [];
      for (let k = weeks - 1; k >= 0; k--) {
        const wk = addDays(monday, -7 * k);
        const key = isoDate(wk);
        const row = { Class: 0, Project: 0, Other: 0 };
        for (const e of this.data.logs) if (e.hours && isoDate(weekStart(parseISO(e.when))) === key) row[e.type] = (row[e.type] || 0) + e.hours;
        out.push([wk, row]);
      }
      return out;
    }
    tag(e) {
      if (e.type === "Class") { const c = this.klass(e.class_id); return `Class: ${c ? this.classLabel(c) : (e.course || "unnamed")}`; }
      if (e.type === "Project") { const p = this.project(e.project_id); return `Project: ${p ? p.name : (e.project_name ?? "?")}`; }
      return "Other";
    }

    logMarkdown(e) {
      const when = parseISO(e.when);
      let meta = `${niceDate(when)}, ${time12(when)} · ${this.tag(e)}`;
      if (e.hours) meta += ` · ${hoursText(e.hours)}`;
      const rel = this.log(e.related_to);
      if (rel) meta += ` · Follow-up to: ${rel.title}`;
      let out = [`## ${e.title}`, "", `*${meta}*`, ""];
      for (const [key] of TEXT_STEPS) if ((e[key] || "").trim()) out.push(`**${SECTION_TITLES[key]}**`, "", e[key].trim(), "");
      const list = (head, items) => { if (items && items.length) out = out.concat([head, ""], items, [""]); };
      list("**Project steps completed**", (e.steps_done || []).map((s) => `- [x] ${s}`));
      list("**Added to do**", (e.assign_added || []).map((a) => `- [ ] ${a.kind || "Homework"}: ${a.title}` + (a.due ? ` (due ${dayText(a.due)})` : "")));
      list("**Turned in**", (e.assign_done || []).map((t) => `- [x] ${t}`));
      list("**Topics covered**", (e.topics_done || []).map((t) => `- [x] ${t}`));
      list("**Added to buy list**", (e.buy_added || []).map((it) => `- [ ] ${itemText(it)}`));
      list("**Bought**", (e.buy_bought || []).map((t) => `- [x] ${t}`));
      out.push("---", "");
      return out.join("\n");
    }
    logMd() {
      return "# Build Log\n\nWeekly progress toward autonomous vehicle software engineering. Newest first.\n\n"
        + this.logs.map((e) => this.logMarkdown(e)).join("\n");
    }
    classesMd() {
      let out = ["# Classes", "", "Every semester and class, with the topics I've covered.", ""];
      for (const x of this.semesters.slice().reverse()) {
        out.push(`## ${x.name}` + (x.school ? ` · ${x.school}` : ""), "");
        for (const c of this.classesIn(x.id)) {
          const done = c.topics.filter((t) => t.done).length;
          out.push(`### ${this.classLabel(c)}`, "", `**Status:** ${c.status}` + (c.topics.length ? ` · **Topics:** ${done}/${c.topics.length}` : ""), "");
          out = out.concat(c.topics.map((t) => `- [${t.done ? "x" : " "}] ${t.text}`));
          out.push("");
        }
      }
      return out.join("\n") + "\n";
    }
    journeyMd() {
      const logs = this.logs;
      const days = logs.map((e) => parseISO(e.when));
      const nweeks = new Set(days.map((d) => isoDate(weekStart(d)))).size;
      const doneP = this.projects.filter((p) => p.status === "Done");
      const doneC = this.data.classes.filter((c) => c.status === "Completed");
      const out = ["# My learning journey", "",
        "Toward autonomous vehicle software engineering. Generated by my Build Log app.", "",
        `- **Logs written:** ${logs.length} across ${nweeks} ` + (nweeks === 1 ? "week" : "weeks"),
        `- **Classes completed:** ${doneC.length} (${fmtG(this.creditsEarned())} credits)`,
        `- **Projects finished:** ${doneP.length} of ${this.projects.length}`,
        `- **Project steps done:** ${sum(this.projects.map((p) => p.steps.filter((s) => s.done).length))}`,
        `- **Class topics covered:** ${sum(this.data.classes.map((c) => c.topics.filter((t) => t.done).length))}`,
        `- **Hours logged:** ${fmtG(this.hours())}`, ""];
      out.push("## Timeline", "");
      for (const x of this.semesters) {
        const names = this.classesIn(x.id).map((c) => this.classLabel(c) + (c.status === "Completed" ? " ✓" : "")).join(", ");
        out.push(`- **${x.name}**: ${names || "no classes yet"}`);
      }
      for (const p of this.projects) out.push(`- **Project:** ${p.name} (${p.status})`);
      out.push("", "## Recent things I learned", "");
      for (const e of logs.filter((e) => (e.learned || "").trim()).slice(0, 10)) {
        const d = parseISO(e.when);
        const first = e.learned.trim().split(/\r\n|\r|\n/)[0];
        out.push(`- *${monDay(d)}, ${d.getFullYear()}* · ${this.tag(e)}: ${first}`);
      }
      return out.join("\n") + "\n";
    }
    projectsMd() {
      let out = ["# Projects", "", "Every project I'm building, with its step checklist and what I still need to buy.", ""];
      const order = { Active: 0, Paused: 1, Done: 2 };
      const ps = this.projects.slice().sort((a, b) => ((order[a.status] ?? 3) - (order[b.status] ?? 3)) || cmp(a.name.toLowerCase(), b.name.toLowerCase()));
      for (const p of ps) {
        const done = p.steps.filter((s) => s.done).length;
        out.push(`## ${p.name}`, "", `**Status:** ${p.status} · **Progress:** ${done}/${p.steps.length} steps`, "");
        if (p.desc) out.push(p.desc, "");
        out = out.concat(p.steps.map((s) => `- [${s.done ? "x" : " "}] ${s.text}`));
        const nxt = p.steps.find((s) => !s.done);
        if (nxt) out.push("", `**Next step:** ${nxt.text}`);
        const open = this.buyOpen(p);
        if (open.length) {
          const total = this.buyTotal(p);
          out.push("", "**Need to buy**" + (total ? ` (about ${money(total)})` : ""), "");
          out = out.concat(open.map((it) => `- [ ] ${itemText(it)}`));
        }
        out.push("");
      }
      return out.join("\n") + "\n";
    }
    publicFiles() {
      return { "LOG.md": this.logMd(), "PROJECTS.md": this.projectsMd(), "CLASSES.md": this.classesMd(), "JOURNEY.md": this.journeyMd() };
    }
  }

  const BL = { TYPES, TEXT_STEPS, GRADES, GRADE_POINTS, CLASS_STATUSES, ASSIGN_KINDS, SECTION_TITLES, MON, DAY,
    parseISO, isoDate, isoMin, isoSec, dateOnly, today, addDays, daysBetween, weekStart, wd, time12, niceDate, monDay,
    nowText, dayText, weekStreak, parseDay, parseWhen, parseDue, dueText, fmtG, hoursText, money, parsePrice,
    itemText, round2, sum, cmp, eq, merge3, mergeData, mergeProfile, emptyData, normalizeData, clone, newId, Store };
  if (typeof module !== "undefined" && module.exports) module.exports = BL; else root.BL = BL;
})(typeof globalThis !== "undefined" ? globalThis : this);
