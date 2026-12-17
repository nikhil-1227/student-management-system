// ================= Prabhat Engineering College : Student Management System =================
// Database: SQLite running in the browser (sql.js, bundled in /lib).
// The database is saved in the browser's localStorage after every change.
// Roles: admin (everything) • teacher (students view, marks, attendance) • student (own profile only)
//
// NOTE: this is a front-end project. Roles are enforced in the user interface, which is fine for a
// demo / college project, but real security needs a server-side backend.

const STORAGE_KEY = "sms_database_v3";          // same key as before: existing data is kept and migrated
const BACKUP_KEY = "sms_backup_before_v4";      // copy of the old database, saved once before migration
const BACKUP_KEY5 = "sms_backup_before_v5";
const AUTH_KEY = "sms_session_uid";
const DB_VERSION = 6;
const DEFAULT_STUDENT_PASSWORD = "student123";
const MAX_SEMESTERS = 12;          // 6-year course x 2

const SUBJECTS_SQL_V4 = `
CREATE TABLE IF NOT EXISTS subjects (
  subject_id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER NOT NULL,
  semester INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 8),
  subject_name TEXT NOT NULL,
  subject_code TEXT NOT NULL,
  teacher_name TEXT,
  UNIQUE (course_id, subject_code),
  UNIQUE (course_id, subject_name COLLATE NOCASE),
  FOREIGN KEY (course_id) REFERENCES courses(course_id)
);`;                                   // only used while upgrading very old databases
// v5: the teacher of a subject is a real teacher account (teacher_id); teacher_name is only a fallback text
const SUBJECTS_TABLE = (name) => `
CREATE TABLE ${name} (
  subject_id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER NOT NULL,
  semester INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 12),
  subject_name TEXT NOT NULL,
  subject_code TEXT NOT NULL,
  teacher_name TEXT,
  teacher_id INTEGER,
  UNIQUE (course_id, subject_code),
  UNIQUE (course_id, subject_name COLLATE NOCASE),
  FOREIGN KEY (course_id) REFERENCES courses(course_id),
  FOREIGN KEY (teacher_id) REFERENCES users(user_id) ON DELETE SET NULL
);`;
const SIGNUP_SQL = `
CREATE TABLE IF NOT EXISTS signup_requests (
  request_id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL CHECK (role IN ('teacher','student')),
  full_name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  roll_no TEXT UNIQUE,
  course_id INTEGER,
  email TEXT,
  phone TEXT,
  created_at TEXT,
  FOREIGN KEY (course_id) REFERENCES courses(course_id) ON DELETE SET NULL
);`;
// name shown for a subject's teacher (needs the subjects table aliased as `sb`)
const TEACHER_EXPR = "COALESCE((SELECT u.full_name FROM users u WHERE u.user_id = sb.teacher_id), sb.teacher_name, 'Not assigned')";
const MARKS_SQL = (name) => `
CREATE TABLE ${name} (
  mark_id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  subject_id INTEGER NOT NULL,
  marks INTEGER NOT NULL CHECK (marks BETWEEN 0 AND 100),
  UNIQUE (student_id, subject_id),
  FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE,
  FOREIGN KEY (subject_id) REFERENCES subjects(subject_id) ON DELETE CASCADE
);`;

// v6: fee management, weekly timetable and exam schedule. `subjects` already knows course + semester + teacher,
// so timetable and exams only point at a subject (no duplicated data that could disagree).
const EXTRA_SQL = `
CREATE TABLE IF NOT EXISTS fees (
  fee_id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  due_date TEXT NOT NULL,
  UNIQUE (student_id, title COLLATE NOCASE),
  FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS fee_payments (
  payment_id INTEGER PRIMARY KEY AUTOINCREMENT,
  fee_id INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  paid_on TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('Cash','UPI','Card','Bank Transfer','Cheque')),
  FOREIGN KEY (fee_id) REFERENCES fees(fee_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS timetable (
  slot_id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id INTEGER NOT NULL,
  day TEXT NOT NULL CHECK (day IN ('Mon','Tue','Wed','Thu','Fri','Sat')),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  room TEXT,
  CHECK (end_time > start_time),
  FOREIGN KEY (subject_id) REFERENCES subjects(subject_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS exams (
  exam_id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id INTEGER NOT NULL,
  exam_type TEXT NOT NULL CHECK (exam_type IN ('Mid Term','Final','Practical')),
  exam_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  room TEXT,
  UNIQUE (subject_id, exam_type),
  CHECK (end_time > start_time),
  FOREIGN KEY (subject_id) REFERENCES subjects(subject_id) ON DELETE CASCADE
);`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS courses (
  course_id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_name TEXT NOT NULL UNIQUE,
  duration_years INTEGER NOT NULL CHECK (duration_years BETWEEN 1 AND 6)
);
CREATE TABLE IF NOT EXISTS students (
  student_id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  roll_no TEXT NOT NULL UNIQUE,
  email TEXT,
  phone TEXT,
  course_id INTEGER NOT NULL,
  photo TEXT,
  FOREIGN KEY (course_id) REFERENCES courses(course_id)
);
${SUBJECTS_TABLE("subjects")}
${MARKS_SQL("marks")}
CREATE TABLE IF NOT EXISTS attendance (
  att_id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  att_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Present','Absent')),
  UNIQUE (student_id, att_date),
  FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS users (
  user_id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','teacher','student')),
  student_id INTEGER,
  full_name TEXT NOT NULL,
  FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE
);
${SIGNUP_SQL}
${EXTRA_SQL}`;

const SEED = `
INSERT INTO courses (course_name, duration_years) VALUES ('B.Tech CSE',4),('B.Tech ECE',4),('BCA',3);
INSERT INTO students (name, roll_no, email, phone, course_id) VALUES
 ('Rahul Verma','CSE001','rahul@mail.com','9876500001',1),
 ('Priya Singh','CSE002','priya@mail.com','9876500002',1),
 ('Amit Kumar','ECE001','amit@mail.com','9876500003',2),
 ('Sneha Gupta','BCA001','sneha@mail.com','9876500004',3);
INSERT INTO subjects (course_id, semester, subject_name, subject_code) VALUES
 (1,3,'Database Management System','CS301'),
 (1,3,'Web Technology','CS302'),
 (1,3,'Operating System','CS303'),
 (1,4,'Computer Networks','CS401'),
 (2,3,'Database Management System','EC301'),
 (2,3,'Web Technology','EC302'),
 (3,3,'Database Management System','BC301'),
 (3,3,'Web Technology','BC302');
INSERT INTO marks (student_id, subject_id, marks) VALUES
 (1,1,82),(1,2,91),(1,3,76),
 (2,1,88),(2,2,79),(2,3,85),
 (3,5,65),(3,6,70),
 (4,7,90),(4,8,94);
INSERT INTO attendance (student_id, att_date, status) VALUES
 (1,'2026-12-10','Present'),(2,'2026-12-10','Present'),(3,'2026-12-10','Absent'),(4,'2026-12-10','Present'),
 (1,'2026-12-11','Present'),(2,'2026-12-11','Absent'),(3,'2026-12-11','Present'),(4,'2026-12-11','Present');`;

const UPSERT_ATT = `INSERT INTO attendance (student_id, att_date, status) VALUES (?,?,?)
                    ON CONFLICT(student_id, att_date) DO UPDATE SET status = excluded.status`;
const UPSERT_MARK = `INSERT INTO marks (student_id, subject_id, marks) VALUES (?,?,?)
                     ON CONFLICT(student_id, subject_id) DO UPDATE SET marks = excluded.marks`;

let db, SQL;
let session = null;        // { userId, username, role, studentId, name }
let pendingPhoto;          // undefined = unchanged, "" = removed, string = new data URL
let currentEditPhoto = "";
let markFormKey = "";      // "studentId|subjectId" currently loaded in the marks form
let bulkKey = "";          // "course|sem|subject" currently drawn in the bulk table
const $ = (id) => document.getElementById(id);

// ---------- password hashing (pure JS SHA-256, works on http/https/file) ----------
function sha256(str) {
  const bytes = new TextEncoder().encode(str);
  const primes = [];
  for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p)) primes.push(n);
  const frac = (x) => Math.floor((x - Math.floor(x)) * 4294967296);
  const K = primes.map((p) => frac(Math.cbrt(p)));
  let H = primes.slice(0, 8).map((p) => frac(Math.sqrt(p)));
  const l = bytes.length, bitLen = l * 8;
  const padLen = ((l + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(padLen);
  buf.set(bytes);
  buf[l] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(padLen - 4, bitLen >>> 0);
  dv.setUint32(padLen - 8, Math.floor(bitLen / 4294967296));
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H = [a, b, c, d, e, f, g, h].map((v, i) => (H[i] + v) >>> 0);
  }
  return H.map((v) => v.toString(16).padStart(8, "0")).join("");
}
const hashPw = (username, password) => sha256("sms::" + username + "::" + password);

// ---------- helpers ----------
function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), 2600);
}
function u8ToB64(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
  return btoa(s);
}
function b64ToU8(b64) {
  const s = atob(b64);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}
function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d + n);
  const p = (x) => String(x).padStart(2, "0");
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
}
function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function toCSV(headers, rows) {
  const q = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
  return [headers.map(q).join(","), ...rows.map((r) => r.map(q).join(","))].join("\r\n");
}
function grade(avg) {
  if (avg >= 90) return "A+";
  if (avg >= 80) return "A";
  if (avg >= 70) return "B";
  if (avg >= 60) return "C";
  if (avg >= 50) return "D";
  if (avg >= 40) return "E";
  return "F";
}
const round1 = (n) => Math.round(n * 10) / 10;
// number of semesters of a course = duration (years) x 2, e.g. a 2-year course has 4 semesters
function courseSemesters(courseId) {
  const c = all("SELECT duration_years FROM courses WHERE course_id=?", [Number(courseId)])[0];
  return c ? Math.min(c.duration_years * 2, MAX_SEMESTERS) : 0;
}
function maxSemesters() {
  const m = all("SELECT MAX(duration_years) AS m FROM courses")[0].m;
  return Math.min((m || 4) * 2, MAX_SEMESTERS);
}
function semOptions(firstLabel, count) {
  const n = count ?? maxSemesters();
  let html = firstLabel ? `<option value="">${firstLabel}</option>` : "";
  for (let s = 1; s <= n; s++) html += `<option value="${s}">Semester ${s}</option>`;
  return html;
}
function setSelect(el, html) {         // refill a <select> and keep the current choice when still valid
  const cur = el.value;
  el.innerHTML = html;
  if ([...el.options].some((o) => o.value === cur)) el.value = cur;
}

// ---------- roles ----------
const allow = (...roles) => !!session && roles.includes(session.role);
function guard(...roles) {
  if (allow(...roles)) return true;
  toast("Not allowed for your role");
  return false;
}

// ---------- database ----------
function save() {
  const data = db.export();             // export() resets PRAGMAs
  db.run("PRAGMA foreign_keys = ON;");
  try { localStorage.setItem(STORAGE_KEY, u8ToB64(data)); }
  catch (e) { console.warn("Could not save to localStorage", e); toast("Warning: storage full, changes may not persist"); }
}
function all(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}
function run(sql, params = []) {   // write + persist
  db.run(sql, params);
  save();
}
function transaction(fn) {         // all-or-nothing writes, then persist
  db.run("BEGIN");
  try { fn(); db.run("COMMIT"); }
  catch (e) { try { db.run("ROLLBACK"); } catch (_) {} throw e; }
  save();
}
function seedUsers() {
  const ins = (u, pw, role, sid, name) =>
    db.run("INSERT INTO users (username, password_hash, role, student_id, full_name) VALUES (?,?,?,?,?)",
           [u, hashPw(u, pw), role, sid, name]);
  ins("admin", "admin123", "admin", null, "Administrator");
  ins("teacher", "teacher123", "teacher", null, "Demo Teacher");
  ins("teacher2", "teacher123", "teacher", null, "Prof. A. Mishra");
  all("SELECT student_id, name, roll_no FROM students").forEach((s) =>
    ins(s.roll_no.toLowerCase(), DEFAULT_STUDENT_PASSWORD, "student", s.student_id, s.name));
  const uid = (u) => all("SELECT user_id FROM users WHERE username=?", [u])[0].user_id;
  const t1 = uid("teacher"), t2 = uid("teacher2");
  ["CS301", "CS401", "EC301", "BC301"].forEach((c) => db.run("UPDATE subjects SET teacher_id=? WHERE subject_code=?", [t1, c]));
  ["CS302", "CS303", "EC302", "BC302"].forEach((c) => db.run("UPDATE subjects SET teacher_id=? WHERE subject_code=?", [t2, c]));
}
// sample fees / timetable / exams for a brand-new database (dates are relative to today so the demo always looks current)
function seedV6() {
  const t = todayStr();
  const d = (n) => addDays(t, n);
  const code = (c) => all("SELECT subject_id FROM subjects WHERE subject_code=?", [c])[0].subject_id;
  const fee = (sid, title, amt, due) => {
    db.run("INSERT INTO fees (student_id, title, amount, due_date) VALUES (?,?,?,?)", [sid, title, amt, due]);
    return all("SELECT last_insert_rowid() AS id")[0].id;
  };
  const pay = (fid, amt, on, mode) => db.run("INSERT INTO fee_payments (fee_id, amount, paid_on, mode) VALUES (?,?,?,?)", [fid, amt, on, mode]);
  [1, 2, 3, 4].forEach((sid) => {
    const tuition = fee(sid, "Semester Tuition Fee", 25000, d(20));
    const exam = fee(sid, "Exam Fee", 1500, d(-5));
    if (sid === 1) pay(tuition, 25000, d(-12), "UPI");
    if (sid === 2) pay(tuition, 10000, d(-3), "Cash");
    if (sid === 4) { pay(tuition, 25000, d(-9), "Bank Transfer"); pay(exam, 1500, d(-8), "Card"); }
  });
  const slot = (c, day, a, b, room) =>
    db.run("INSERT INTO timetable (subject_id, day, start_time, end_time, room) VALUES (?,?,?,?,?)", [code(c), day, a, b, room]);
  slot("CS301", "Mon", "09:00", "10:00", "R101"); slot("CS302", "Mon", "10:00", "11:00", "R101");
  slot("CS303", "Tue", "09:00", "10:00", "R102"); slot("CS301", "Wed", "09:00", "10:00", "R101");
  slot("CS302", "Wed", "10:00", "11:00", "R101"); slot("CS303", "Thu", "09:00", "10:00", "R102");
  slot("CS301", "Fri", "09:00", "10:00", "R101");
  slot("CS401", "Tue", "11:00", "12:00", "R103"); slot("CS401", "Thu", "11:00", "12:00", "R103");
  slot("EC301", "Mon", "11:00", "12:00", "R201"); slot("EC302", "Tue", "10:00", "11:00", "R201");
  slot("EC301", "Thu", "10:00", "11:00", "R201"); slot("EC302", "Fri", "10:00", "11:00", "R201");
  slot("BC301", "Mon", "12:00", "13:00", "R301"); slot("BC302", "Tue", "12:00", "13:00", "R301");
  slot("BC302", "Wed", "11:00", "12:00", "R301"); slot("BC301", "Fri", "11:00", "12:00", "R301");
  const exam = (c, type, day, a, b, room) =>
    db.run("INSERT INTO exams (subject_id, exam_type, exam_date, start_time, end_time, room) VALUES (?,?,?,?,?,?)", [code(c), type, d(day), a, b, room]);
  exam("CS301", "Mid Term", 7, "10:00", "12:00", "Hall A"); exam("CS302", "Mid Term", 9, "10:00", "12:00", "Hall A");
  exam("CS303", "Mid Term", 11, "10:00", "12:00", "Hall A"); exam("CS401", "Final", 20, "10:00", "13:00", "Hall B");
  exam("EC301", "Mid Term", 7, "14:00", "16:00", "Hall C"); exam("EC302", "Mid Term", 9, "14:00", "16:00", "Hall C");
  exam("BC301", "Mid Term", 8, "10:00", "12:00", "Hall D"); exam("BC302", "Mid Term", 10, "10:00", "12:00", "Hall D");
}
// existing databases (v3/v4/v5 or a v6 one) only get the new, empty tables: nothing is changed or deleted
function ensureV6() {
  db.run(SIGNUP_SQL);
  const had = all("SELECT 1 FROM sqlite_master WHERE type='table' AND name='fees'").length > 0;
  db.run(EXTRA_SQL);
  if (!had) { db.run("PRAGMA user_version = " + DB_VERSION); save(); }
}
function freshDb() {
  db = new SQL.Database();
  db.run("PRAGMA foreign_keys = ON;");
  db.run(SCHEMA);
  db.run(SEED);
  seedUsers();
  seedV6();
  db.run("PRAGMA user_version = " + DB_VERSION);
  save();
}
const hasCol = (table, col) => all(`PRAGMA table_info(${table})`).some((c) => c.name === col);

// v3 -> v4: old databases kept the subject as free text inside `marks`. Move it to the `subjects` table,
// remove duplicate (student, subject) rows (the newest one wins) and keep everything else untouched.
function migrateV4() {
  transaction(() => {
    db.run(SUBJECTS_SQL_V4);
    const old = all(`SELECT m.student_id, TRIM(m.subject) AS subject, m.marks, s.course_id
                     FROM marks m JOIN students s ON s.student_id = m.student_id ORDER BY m.mark_id`);
    const subjectOf = {}, counter = {}, latest = {};
    old.forEach((r) => {
      const name = r.subject || "Subject";
      const key = r.course_id + "|" + name.toLowerCase();
      if (!(key in subjectOf)) {
        counter[r.course_id] = (counter[r.course_id] || 0) + 1;
        const code = "SUB" + String(counter[r.course_id]).padStart(2, "0");
        db.run("INSERT INTO subjects (course_id, semester, subject_name, subject_code, teacher_name) VALUES (?,?,?,?,?)",
               [r.course_id, 1, name, code, "Not assigned"]);
        subjectOf[key] = all("SELECT last_insert_rowid() AS id")[0].id;
      }
      latest[r.student_id + "|" + subjectOf[key]] = [r.student_id, subjectOf[key], r.marks];
    });
    db.run(MARKS_SQL("marks_new"));
    Object.values(latest).forEach((v) => db.run("INSERT INTO marks_new (student_id, subject_id, marks) VALUES (?,?,?)", v));
    db.run("DROP TABLE marks");
    db.run("ALTER TABLE marks_new RENAME TO marks");
    db.run("PRAGMA user_version = 4");
  });
}

// v4 -> v5: subjects get a real teacher link (teacher_id), semesters up to 12, and signup requests are added.
// `subjects` is the parent of `marks`, so it is rebuilt with foreign keys switched OFF (otherwise dropping it
// would delete the marks). The old typed teacher name is matched to a teacher account when it is unambiguous.
function migrateV5() {
  db.run("PRAGMA foreign_keys = OFF;");
  try {
    transaction(() => {
      db.run(SUBJECTS_TABLE("subjects_new"));
      const teachers = all("SELECT user_id, username, full_name FROM users WHERE role='teacher'");
      all("SELECT * FROM subjects ORDER BY subject_id").forEach((r) => {
        const nm = String(r.teacher_name || "").trim().toLowerCase();
        let tid = null;
        if (nm && nm !== "not assigned") {
          const hit = teachers.filter((t) => t.full_name.trim().toLowerCase() === nm || t.username.toLowerCase() === nm);
          if (hit.length === 1) tid = hit[0].user_id;
        }
        db.run(`INSERT INTO subjects_new (subject_id, course_id, semester, subject_name, subject_code, teacher_name, teacher_id)
                VALUES (?,?,?,?,?,?,?)`,
               [r.subject_id, r.course_id, r.semester, r.subject_name, r.subject_code, r.teacher_name, tid]);
      });
      db.run("DROP TABLE subjects");
      db.run("ALTER TABLE subjects_new RENAME TO subjects");
      db.run(SIGNUP_SQL);
      db.run("PRAGMA user_version = " + DB_VERSION);
      const bad = all("PRAGMA foreign_key_check");
      if (bad.length) throw new Error("Upgrade check failed (foreign keys)");
    });
  } finally {
    db.run("PRAGMA foreign_keys = ON;");
  }
}

async function initDb() {
  SQL = await initSqlJs({ locateFile: (f) => "lib/" + f });
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) { freshDb(); return; }
  try {
    db = new SQL.Database(b64ToU8(saved));
    db.run("PRAGMA foreign_keys = ON;");
    all("SELECT 1 FROM users LIMIT 1");
    all("SELECT 1 FROM students LIMIT 1");
  } catch (e) {
    try { localStorage.setItem(BACKUP_KEY + "_unreadable", saved); } catch (_) {}
    freshDb();
    return;
  }
  const needV4 = !hasCol("marks", "subject_id");
  const needV5 = needV4 || !hasCol("subjects", "teacher_id");
  if (!needV5) { ensureV6(); return; }
  try { localStorage.setItem(needV4 ? BACKUP_KEY : BACKUP_KEY5, saved); } catch (_) {}   // safety copy of the old data
  if (needV4) migrateV4();
  migrateV5();
  ensureV6();
}

// ---------- table / chart builders ----------
function buildTable(el, headers, rows, rowFn) {
  el.classList.add("stack");           // on phones the table is shown as cards (see CSS)
  if (!rows.length) { el.innerHTML = "<tr><td>No records found.</td></tr>"; return; }
  el.innerHTML =
    "<thead><tr>" + headers.map((h) => `<th>${esc(h)}</th>`).join("") + "</tr></thead><tbody>" +
    rows.map(rowFn).join("") + "</tbody>";
  el.querySelectorAll("tbody tr").forEach((tr) =>
    [...tr.children].forEach((td, i) => td.setAttribute("data-label", headers[i] || "")));
}
function barsHTML(rows, labelKey, valueKey, max) {
  if (!rows.length) return "<p class='muted'>No data yet.</p>";
  const top = max || Math.max(...rows.map((r) => r[valueKey]), 1);
  return rows.map((r) =>
    `<div class="bar-row"><span class="bar-label" title="${esc(r[labelKey])}">${esc(r[labelKey])}</span>
     <div class="bar-track"><div class="bar-fill" style="width:${(r[valueKey] / top) * 100}%"></div></div>
     <b>${r[valueKey]}</b></div>`).join("");
}
function avatar(s, size) {
  const ok = s.photo && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s.photo);
  if (ok) return `<img class="avatar ${size || ""}" src="${esc(s.photo)}" alt="${esc(s.name)}">`;
  const ini = String(s.name || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return `<span class="avatar ${size || ""} ph">${esc(ini)}</span>`;
}

// ---------- render ----------
function renderAll() {
  if (!session) return;
  if (session.role === "student") { renderMyProfile(); renderTimetable(); renderExams(); renderFees(); return; }
  renderDashboard();
  renderCourseSelects();
  renderStudents();
  renderMarks();
  renderAttendance();
  renderTimetable();
  renderExams();
  if (session.role === "admin") { renderCourses(); renderSubjects(); renderUsers(); renderFees(); }
}

function renderDashboard() {
  $("statStudents").textContent = all("SELECT COUNT(*) AS n FROM students")[0].n;
  $("statCourses").textContent = all("SELECT COUNT(*) AS n FROM courses")[0].n;
  $("statAvg").textContent = all("SELECT ROUND(AVG(marks),1) AS a FROM marks")[0].a ?? 0;
  const att = all("SELECT ROUND(100.0*SUM(status='Present')/COUNT(*),1) AS p FROM attendance")[0].p;
  $("statAtt").textContent = (att ?? 0) + "%";

  $("chartCourse").innerHTML = barsHTML(
    all(`SELECT c.course_name AS label, COUNT(s.student_id) AS total
         FROM courses c LEFT JOIN students s ON c.course_id = s.course_id GROUP BY c.course_id`),
    "label", "total");
  $("chartMarks").innerHTML = barsHTML(
    all(`SELECT s.name AS label, ROUND(AVG(m.marks),1) AS avg_marks
         FROM students s JOIN marks m ON s.student_id = m.student_id
         GROUP BY s.student_id ORDER BY avg_marks DESC`),
    "label", "avg_marks", 100);

  buildTable($("topTable"), ["#", "Name", "Roll No", "Average", "Grade"],
    all(`SELECT s.name, s.roll_no, ROUND(AVG(m.marks),1) AS avg_marks
         FROM students s JOIN marks m ON s.student_id = m.student_id
         GROUP BY s.student_id ORDER BY avg_marks DESC LIMIT 5`),
    (r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td>${esc(r.roll_no)}</td><td>${r.avg_marks}</td><td>${grade(r.avg_marks)}</td></tr>`);
}

function renderCourseSelects() {
  const courses = all("SELECT * FROM courses ORDER BY course_name");
  const opts = courses.map((c) => `<option value="${c.course_id}">${esc(c.course_name)}</option>`).join("");
  setSelect($("scourse"), '<option value="">Select Course</option>' + opts);
  setSelect($("filterCourse"), '<option value="">All Courses</option>' + opts);
  setSelect($("subCourse"), '<option value="">Select Course</option>' + opts);
  setSelect($("subFilterCourse"), '<option value="">All Courses</option>' + opts);
}

function renderCourses() {
  const rows = all(`SELECT c.course_id, c.course_name, c.duration_years,
                           (SELECT COUNT(*) FROM students s WHERE s.course_id = c.course_id) AS total,
                           (SELECT COUNT(*) FROM subjects b WHERE b.course_id = c.course_id) AS subjects
                    FROM courses c ORDER BY c.course_name`);
  buildTable($("courseTable"), ["ID", "Course", "Duration (yrs)", "Students", "Subjects", "Action"], rows,
    (r) => `<tr><td>${r.course_id}</td><td>${esc(r.course_name)}</td><td>${r.duration_years}</td><td>${r.total}</td><td>${r.subjects}</td>
      <td><button class="btn small red" onclick="deleteCourse(${r.course_id})">Delete</button></td></tr>`);
}

const SORTS = ["s.student_id DESC", "s.name ASC", "s.roll_no ASC"];
function studentQuery() {
  const q = "%" + $("search").value.trim() + "%";
  const cid = $("filterCourse").value;
  const sort = SORTS.includes($("sortBy").value) ? $("sortBy").value : SORTS[0];   // whitelist
  let sql = `SELECT s.*, c.course_name FROM students s LEFT JOIN courses c ON s.course_id = c.course_id
             WHERE (s.name LIKE ? OR s.roll_no LIKE ?)`;
  const params = [q, q];
  if (cid) { sql += " AND s.course_id = ?"; params.push(Number(cid)); }
  sql += " ORDER BY " + sort;
  return all(sql, params);
}
function renderStudents() {
  const rows = studentQuery();
  const isAdmin = allow("admin");
  $("studentCount").textContent = rows.length;
  buildTable($("studentTable"), ["Photo", "ID", "Name", "Roll No", "Email", "Phone", "Course", "Action"], rows,
    (r) => `<tr>
      <td>${avatar(r)}</td><td>${r.student_id}</td><td>${esc(r.name)}</td><td>${esc(r.roll_no)}</td>
      <td>${esc(r.email)}</td><td>${esc(r.phone)}</td><td>${esc(r.course_name)}</td>
      <td><button class="btn small grey" onclick="openReport(${r.student_id})">🖨 Report</button>` +
      (isAdmin ? `<button class="btn small" onclick="editStudent(${r.student_id})">Edit</button>
          <button class="btn small red" onclick="deleteStudent(${r.student_id})">Delete</button>` : "") +
      `</td></tr>`);

  let stuSql = "SELECT student_id, name, roll_no FROM students";
  const stuParams = [];
  if (allow("teacher")) {   // a teacher picks marks students only from the courses / subjects he teaches
    stuSql += ` WHERE course_id IN (SELECT course_id FROM subjects WHERE teacher_id = ?)
                   OR student_id IN (SELECT m.student_id FROM marks m JOIN subjects sb ON sb.subject_id = m.subject_id WHERE sb.teacher_id = ?)`;
    stuParams.push(session.userId, session.userId);
  }
  const students = all(stuSql + " ORDER BY name", stuParams);
  const opts = students.map((s) => `<option value="${s.student_id}">${esc(s.name)} (${esc(s.roll_no)})</option>`).join("");
  setSelect($("mstudent"), '<option value="">Select Student</option>' + opts);
  setSelect($("markFilterStudent"), '<option value="">All Students</option>' + opts);
}

// ---------- subjects (admin) ----------
function teacherOptions(firstLabel) {
  const t = all("SELECT user_id, username, full_name FROM users WHERE role='teacher' ORDER BY full_name");
  return `<option value="">${firstLabel}</option>` +
    t.map((x) => `<option value="${x.user_id}">${esc(x.full_name)} (${esc(x.username)})</option>`).join("");
}
// semesters offered = course duration x 2 (a 2-year course shows only 4 semesters)
function refreshSubSem() {
  const sel = $("subSem"), cid = $("subCourse").value, cur = sel.value;
  if (!cid) { sel.innerHTML = '<option value="">Select course first</option>'; sel.disabled = true; return; }
  sel.disabled = false;
  sel.innerHTML = semOptions("Select Semester", courseSemesters(cid));
  if ([...sel.options].some((o) => o.value === cur)) sel.value = cur;
}
function renderSubjects() {
  setSelect($("subTeacher"), teacherOptions("— Not assigned yet —"));
  refreshSubSem();
  const cid = $("subFilterCourse").value;
  setSelect($("subFilterSem"), semOptions("All Semesters", cid ? courseSemesters(cid) : maxSemesters()));
  const sem = $("subFilterSem").value;
  let sql = `SELECT sb.*, c.course_name, ${TEACHER_EXPR} AS teacher_shown,
                    (SELECT COUNT(*) FROM marks m WHERE m.subject_id = sb.subject_id) AS n_marks
             FROM subjects sb JOIN courses c ON c.course_id = sb.course_id WHERE 1=1`;
  const params = [];
  if (cid) { sql += " AND sb.course_id = ?"; params.push(Number(cid)); }
  if (sem) { sql += " AND sb.semester = ?"; params.push(Number(sem)); }
  sql += " ORDER BY c.course_name, sb.semester, sb.subject_name";
  const rows = all(sql, params);
  $("subjectCount").textContent = rows.length;
  const teacherCell = (r) => r.teacher_id ? esc(r.teacher_shown)
    : (r.teacher_name && r.teacher_name !== "Not assigned"
        ? `${esc(r.teacher_name)} <small class="muted">(no teacher login - edit &amp; select)</small>`
        : '<span class="muted">Not assigned</span>');
  buildTable($("subjectTable"), ["Course", "Sem", "Code", "Subject", "Teacher", "Marks entered", "Action"], rows,
    (r) => `<tr><td>${esc(r.course_name)}</td><td>${r.semester}</td><td>${esc(r.subject_code)}</td>
      <td>${esc(r.subject_name)}</td><td>${teacherCell(r)}</td><td>${r.n_marks}</td>
      <td><button class="btn small" onclick="editSubject(${r.subject_id})">Edit</button>
          <button class="btn small red" onclick="deleteSubject(${r.subject_id})">Delete</button></td></tr>`);
}
function resetSubjectForm() {
  $("subjectForm").reset();
  $("subid").value = "";
  $("subjectTitle").textContent = "Add Subject";
  $("saveSubject").textContent = "Add Subject";
  $("cancelSubject").hidden = true;
  $("subTeacherNote").hidden = true;
  if (db) refreshSubSem();
}
$("cancelSubject").addEventListener("click", resetSubjectForm);
$("subCourse").addEventListener("change", () => { $("subSem").value = ""; refreshSubSem(); });
$("subFilterCourse").addEventListener("change", () => { $("subFilterSem").value = ""; renderSubjects(); });
$("subFilterSem").addEventListener("change", renderSubjects);
$("subjectForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!guard("admin")) return;
  const id = $("subid").value;
  const course = Number($("subCourse").value), sem = Number($("subSem").value);
  const name = $("subName").value.trim().replace(/\s+/g, " ");
  const code = $("subCode").value.trim().toUpperCase();
  const teacherId = Number($("subTeacher").value) || null;
  if (!course) return toast("Select a course");
  const cur = id ? all("SELECT course_id, semester, teacher_id, teacher_name FROM subjects WHERE subject_id=?", [Number(id)])[0] : null;
  const maxSem = courseSemesters(course);
  const unchanged = cur && cur.course_id === course && cur.semester === sem;
  if (!Number.isInteger(sem) || sem < 1) return toast("Select a semester");
  if (sem > maxSem && !unchanged) return toast(`Is course me sirf ${maxSem} semesters hain`);
  if (name.length < 2) return toast("Enter the subject name");
  if (!/^[A-Z0-9._-]{2,12}$/.test(code)) return toast("Subject code: 2-12 letters/numbers (e.g. CS301)");
  let teacherName = null;
  if (teacherId) {
    const t = all("SELECT full_name FROM users WHERE user_id=? AND role='teacher'", [teacherId])[0];
    if (!t) return toast("Selected teacher not found");
    teacherName = t.full_name;
  } else if (cur && !cur.teacher_id) {
    teacherName = cur.teacher_name;           // keep an old typed name until the admin picks a real teacher
  }
  try {
    if (id) {
      const n = all("SELECT COUNT(*) AS n FROM marks WHERE subject_id=?", [Number(id)])[0].n;
      if (cur && cur.course_id !== course && n > 0) return toast("Course cannot be changed: marks are already entered for this subject");
      run("UPDATE subjects SET course_id=?, semester=?, subject_name=?, subject_code=?, teacher_name=?, teacher_id=? WHERE subject_id=?",
          [course, sem, name, code, teacherName, teacherId, Number(id)]);
      toast("Subject updated ✔");
    } else {
      run("INSERT INTO subjects (course_id, semester, subject_name, subject_code, teacher_name, teacher_id) VALUES (?,?,?,?,?,?)",
          [course, sem, name, code, teacherName, teacherId]);
      toast("Subject added ✔");
    }
    resetSubjectForm();
    markFormKey = ""; bulkKey = "";
    renderAll();
  } catch (err) {
    toast(err.message.includes("subject_code") ? "This subject code already exists in the course"
        : err.message.includes("subject_name") ? "This subject already exists in the course"
        : "Error: " + err.message);
  }
});
function editSubject(id) {
  if (!guard("admin")) return;
  const s = all("SELECT * FROM subjects WHERE subject_id=?", [id])[0];
  if (!s) return;
  $("subid").value = s.subject_id;
  $("subCourse").value = s.course_id;
  refreshSubSem();
  if (![...$("subSem").options].some((o) => o.value === String(s.semester)))
    $("subSem").insertAdjacentHTML("beforeend", `<option value="${s.semester}">Semester ${s.semester} (outside course duration)</option>`);
  $("subSem").value = s.semester;
  $("subName").value = s.subject_name;
  $("subCode").value = s.subject_code;
  $("subTeacher").value = s.teacher_id || "";
  const legacy = !s.teacher_id && s.teacher_name && s.teacher_name !== "Not assigned";
  $("subTeacherNote").hidden = !legacy;
  if (legacy) $("subTeacherNote").textContent = `Purana teacher naam: "${s.teacher_name}". Dropdown se registered teacher chuno.`;
  $("subjectTitle").textContent = "Edit Subject";
  $("saveSubject").textContent = "Update Subject";
  $("cancelSubject").hidden = false;
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function deleteSubject(id) {
  if (!guard("admin")) return;
  const n = all("SELECT COUNT(*) AS n FROM marks WHERE subject_id=?", [id])[0].n;
  if (!confirm(n ? `This subject has ${n} mark entries. Deleting it will delete those marks too. Continue?` : "Delete this subject?")) return;
  run("DELETE FROM subjects WHERE subject_id=?", [id]);
  if ($("subid").value == id) resetSubjectForm();
  markFormKey = ""; bulkKey = "";
  toast("Subject deleted");
  renderAll();
}

// ---------- marks ----------
// A teacher can enter / change marks only for the subjects assigned to him (subjects.teacher_id).
function canMarkSubject(subjectId) {
  if (allow("admin")) return true;
  if (!allow("teacher")) return false;
  return all("SELECT 1 FROM subjects WHERE subject_id=? AND teacher_id=?", [Number(subjectId), session.userId]).length > 0;
}
function denyOwn() { toast("Aap sirf apne subject ke marks bhar/badal sakte ho"); }

function resultRows() {
  return all(`SELECT s.student_id, s.name, s.roll_no, COUNT(m.mark_id) AS subjects,
                     SUM(m.marks) AS total, ROUND(AVG(m.marks),1) AS avg_marks
              FROM students s JOIN marks m ON s.student_id = m.student_id
              GROUP BY s.student_id ORDER BY avg_marks DESC, s.name`);
}
function renderMarks() {
  fillMarkSubjects();
  setSelect($("markFilterSem"), semOptions("All Semesters"));

  const note = $("teacherNote");
  if (allow("teacher")) {
    const mine = all(`SELECT sb.subject_code, sb.subject_name, sb.semester, c.course_name
                      FROM subjects sb JOIN courses c ON c.course_id = sb.course_id
                      WHERE sb.teacher_id = ? ORDER BY c.course_name, sb.semester, sb.subject_name`, [session.userId]);
    note.hidden = false;
    note.textContent = mine.length
      ? "Aap in subjects ke marks bhar sakte ho: " + mine.map((m) => `${m.subject_code} (${m.subject_name}, ${m.course_name} Sem ${m.semester})`).join(" • ")
      : "Abhi aapko koi subject assign nahi hua. Admin se Subjects me aapka naam select karwao.";
  } else note.hidden = true;

  buildTable($("resultTable"), ["Name", "Roll No", "Subjects", "Total", "Average", "Grade", "Result"], resultRows(),
    (r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.roll_no)}</td><td>${r.subjects}</td>
      <td>${r.total}</td><td>${r.avg_marks}</td><td>${grade(r.avg_marks)}</td>
      <td class="${r.avg_marks >= 40 ? "pass" : "fail"}">${r.avg_marks >= 40 ? "PASS" : "FAIL"}</td></tr>`);

  const fs = $("markFilterStudent").value, fm = $("markFilterSem").value;
  let sql = `SELECT m.mark_id, s.name, s.roll_no, sb.semester, sb.subject_code, sb.subject_name, ${TEACHER_EXPR} AS teacher_name, m.marks
             FROM marks m JOIN students s ON m.student_id = s.student_id
             JOIN subjects sb ON sb.subject_id = m.subject_id WHERE 1=1`;
  const params = [];
  if (fs) { sql += " AND m.student_id = ?"; params.push(Number(fs)); }
  if (fm) { sql += " AND sb.semester = ?"; params.push(Number(fm)); }
  if (allow("teacher")) { sql += " AND sb.teacher_id = ?"; params.push(session.userId); }
  sql += " ORDER BY s.name, sb.semester, sb.subject_name";
  const rows = all(sql, params);
  $("markCount").textContent = rows.length;
  buildTable($("markTable"), ["Student", "Roll No", "Sem", "Code", "Subject", "Teacher", "Marks", "Action"], rows,
    (r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.roll_no)}</td><td>${r.semester}</td><td>${esc(r.subject_code)}</td>
      <td>${esc(r.subject_name)}</td><td>${esc(r.teacher_name)}</td><td>${r.marks}</td>
      <td><button class="btn small" onclick="editMark(${r.mark_id})">Edit</button>
          <button class="btn small red" onclick="deleteMark(${r.mark_id})">Delete</button></td></tr>`);
  if (allow("admin", "teacher")) renderBulk();
}
$("markFilterStudent").addEventListener("change", renderMarks);
$("markFilterSem").addEventListener("change", renderMarks);

// subject dropdown depends on the chosen student (his course, grouped by semester); a teacher sees only his own subjects
function fillMarkSubjects() {
  const sel = $("msubject");
  const sid = Number($("mstudent").value);
  const empty = (text) => { sel.innerHTML = `<option value="">${text}</option>`; sel.disabled = true; markFormKey = ""; $("markHint").textContent = ""; };
  if (!sid) return empty("Select student first");
  let sql = `SELECT * FROM subjects
             WHERE (course_id = (SELECT course_id FROM students WHERE student_id = ?)
                    OR subject_id IN (SELECT subject_id FROM marks WHERE student_id = ?))`;
  const params = [sid, sid];
  if (allow("teacher")) { sql += " AND teacher_id = ?"; params.push(session.userId); }
  const subs = all(sql + " ORDER BY semester, subject_name", params);
  const cur = sel.value;
  if (!subs.length) return empty(allow("teacher") ? "Is student ke course me aapka koi subject nahi" : "No subjects for this course (admin must add)");
  let html = '<option value="">Select Subject</option>', lastSem = null;
  subs.forEach((s) => {
    if (s.semester !== lastSem) { if (lastSem !== null) html += "</optgroup>"; html += `<optgroup label="Semester ${s.semester}">`; lastSem = s.semester; }
    html += `<option value="${s.subject_id}">${esc(s.subject_code)} - ${esc(s.subject_name)}</option>`;
  });
  html += "</optgroup>";
  sel.innerHTML = html;
  sel.disabled = false;
  if ([...sel.options].some((o) => o.value === cur)) sel.value = cur;
  onMarkSelection();
}
// when student + subject are chosen, show the existing marks so they are updated, not duplicated
function onMarkSelection() {
  const sid = Number($("mstudent").value), sub = Number($("msubject").value);
  const key = sid + "|" + sub;
  if (key === markFormKey) return;
  markFormKey = key;
  if (!sid || !sub) {
    $("saveMark").textContent = "Add Marks";
    $("markHint").textContent = "";
    $("mmarks").value = "";
    return;
  }
  const ex = all("SELECT marks FROM marks WHERE student_id=? AND subject_id=?", [sid, sub])[0];
  if (ex) {
    $("mmarks").value = ex.marks;
    $("saveMark").textContent = "Update Marks";
    $("markHint").textContent = `Marks already entered: ${ex.marks}. Saving will update them (no duplicate).`;
  } else {
    $("mmarks").value = "";
    $("saveMark").textContent = "Add Marks";
    $("markHint").textContent = "No marks entered yet for this subject.";
  }
}
$("mstudent").addEventListener("change", () => { $("msubject").value = ""; markFormKey = ""; fillMarkSubjects(); onMarkSelection(); });
$("msubject").addEventListener("change", onMarkSelection);

$("markForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!guard("admin", "teacher")) return;
  const sid = Number($("mstudent").value), sub = Number($("msubject").value);
  const raw = $("mmarks").value.trim(), val = Number(raw);
  if (!sid) return toast("Select a student");
  if (!sub) return toast("Select a subject");
  if (!canMarkSubject(sub)) return denyOwn();
  if (!/^\d{1,3}$/.test(raw) || val > 100) return toast("Marks must be a whole number from 0 to 100");
  try {
    const existed = all("SELECT 1 FROM marks WHERE student_id=? AND subject_id=?", [sid, sub]).length > 0;
    run(UPSERT_MARK, [sid, sub, val]);
    toast(existed ? "Marks updated ✔" : "Marks added ✔");
    $("msubject").value = "";
    markFormKey = "";
    onMarkSelection();
    renderAll();
  } catch (err) { toast("Error: " + err.message); }
});
function editMark(id) {
  if (!guard("admin", "teacher")) return;
  const m = all("SELECT * FROM marks WHERE mark_id=?", [id])[0];
  if (!m) return;
  if (!canMarkSubject(m.subject_id)) return denyOwn();
  $("mstudent").value = m.student_id;
  markFormKey = "";
  fillMarkSubjects();
  $("msubject").value = m.subject_id;
  markFormKey = "";
  onMarkSelection();
  $("mmarks").focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function deleteMark(id) {
  if (!guard("admin", "teacher")) return;
  const m = all("SELECT subject_id FROM marks WHERE mark_id=?", [id])[0];
  if (!m) return;
  if (!canMarkSubject(m.subject_id)) return denyOwn();
  run("DELETE FROM marks WHERE mark_id=?", [id]);
  markFormKey = ""; bulkKey = "";
  toast("Mark deleted");
  renderAll();
}
$("exportResult").addEventListener("click", () => {
  if (!guard("admin", "teacher")) return;
  const rows = resultRows();
  if (!rows.length) return toast("Nothing to export");
  download("results.csv",
    toCSV(["Name", "Roll No", "Subjects", "Total", "Average", "Grade", "Result"],
      rows.map((r) => [r.name, r.roll_no, r.subjects, r.total, r.avg_marks, grade(r.avg_marks), r.avg_marks >= 40 ? "PASS" : "FAIL"])),
    "text/csv;charset=utf-8");
  toast("results.csv downloaded");
});

// ---------- bulk marks entry (admin: every subject, teacher: only his own subjects) ----------
function renderBulk() {
  const teacher = allow("teacher");
  const courses = teacher
    ? all(`SELECT DISTINCT c.course_id, c.course_name FROM courses c JOIN subjects sb ON sb.course_id = c.course_id
           WHERE sb.teacher_id = ? ORDER BY c.course_name`, [session.userId])
    : all("SELECT course_id, course_name FROM courses ORDER BY course_name");
  setSelect($("bulkCourse"), '<option value="">Select Course</option>' +
    courses.map((c) => `<option value="${c.course_id}">${esc(c.course_name)}</option>`).join(""));
  const course = $("bulkCourse").value;
  setSelect($("bulkSem"), course ? semOptions("Select Semester", courseSemesters(course)) : '<option value="">Select Semester</option>');
  const sem = $("bulkSem").value;
  let subs = [];
  if (course && sem) {
    let q = "SELECT * FROM subjects WHERE course_id=? AND semester=?";
    const p = [Number(course), Number(sem)];
    if (teacher) { q += " AND teacher_id=?"; p.push(session.userId); }
    subs = all(q + " ORDER BY subject_name", p);
  }
  const cur = $("bulkSubject").value;
  $("bulkSubject").innerHTML = (course && sem
      ? (subs.length ? '<option value="">Select Subject</option>' : `<option value="">${teacher ? "Is semester me aapka koi subject nahi" : "No subjects in this semester"}</option>`)
      : '<option value="">Select Subject</option>') +
    subs.map((s) => `<option value="${s.subject_id}">${esc(s.subject_code)} - ${esc(s.subject_name)}</option>`).join("");
  if ([...$("bulkSubject").options].some((o) => o.value === cur)) $("bulkSubject").value = cur;
  drawBulkTable(false);
}
function drawBulkTable(force) {
  const course = $("bulkCourse").value, sem = $("bulkSem").value, sub = $("bulkSubject").value;
  const key = course + "|" + sem + "|" + sub;
  if (!force && key === bulkKey) return;
  bulkKey = key;
  const table = $("bulkTable");
  const none = (msg) => { table.innerHTML = ""; $("bulkSave").hidden = true; $("bulkInfo").textContent = msg; };
  const help = allow("teacher")
    ? "Course, semester aur apna subject chuno, phir sab students ke marks ek saath bharo. Khaali chhode gaye marks change nahi hote."
    : "Course, semester aur subject chuno, phir sab students ke marks ek saath bharo. Khaali chhode gaye marks change nahi hote.";
  if (!course || !sem || !sub) return none(help);
  const s = all(`SELECT sb.*, ${TEACHER_EXPR} AS teacher_shown FROM subjects sb WHERE sb.subject_id=?`, [Number(sub)])[0];
  if (!s || !canMarkSubject(s.subject_id)) return none(help);
  const students = all(`SELECT st.student_id, st.name, st.roll_no, m.marks
                        FROM students st LEFT JOIN marks m ON m.student_id = st.student_id AND m.subject_id = ?
                        WHERE st.course_id = ? ORDER BY st.roll_no`, [s.subject_id, s.course_id]);
  $("bulkInfo").textContent = `${s.subject_name} (${s.subject_code}) • Semester ${s.semester} • Teacher: ${s.teacher_shown || "-"} • ${students.length} student(s)`;
  buildTable(table, ["Roll No", "Name", "Marks (0-100)"], students,
    (r) => `<tr><td>${esc(r.roll_no)}</td><td>${esc(r.name)}</td>
      <td><input class="bulk-input" type="number" min="0" max="100" step="1" data-sid="${r.student_id}" data-roll="${esc(r.roll_no)}" value="${r.marks ?? ""}"></td></tr>`);
  $("bulkSave").hidden = students.length === 0;
}
["bulkCourse", "bulkSem", "bulkSubject"].forEach((id) =>
  $(id).addEventListener("change", () => { if (id !== "bulkSubject") $("bulkSubject").value = ""; renderBulk(); }));
$("bulkSave").addEventListener("click", () => {
  if (!guard("admin", "teacher")) return;
  const sub = Number($("bulkSubject").value);
  if (!sub) return toast("Select a subject");
  if (!canMarkSubject(sub)) return denyOwn();
  const updates = [];
  for (const inp of document.querySelectorAll("#bulkTable .bulk-input")) {
    const v = inp.value.trim();
    if (v === "") continue;
    if (!/^\d{1,3}$/.test(v) || Number(v) > 100) { toast(`Invalid marks for ${inp.dataset.roll} (0-100 only)`); inp.focus(); return; }
    updates.push([Number(inp.dataset.sid), sub, Number(v)]);
  }
  if (!updates.length) return toast("Enter marks for at least one student");
  try {
    transaction(() => updates.forEach((u) => db.run(UPSERT_MARK, u)));
    toast(`Marks saved for ${updates.length} student(s) ✔`);
    markFormKey = "";
    drawBulkTable(true);
    renderMarks();
    renderDashboard();
  } catch (err) { toast("Error: " + err.message); }
});

// ---------- attendance (admin + teacher): Present / Absent save instantly ----------
function attendanceMap(date) {
  const m = {};
  all("SELECT student_id, status FROM attendance WHERE att_date = ?", [date]).forEach((r) => (m[r.student_id] = r.status));
  return m;
}
function renderAttendance() {
  const date = $("attDate").value || todayStr();
  const students = all("SELECT student_id, name, roll_no FROM students ORDER BY roll_no");
  const st = attendanceMap(date);
  buildTable($("attTable"), ["Roll No", "Name", "Attendance"], students,
    (s) => `<tr data-name="${esc(s.name)}"><td>${esc(s.roll_no)}</td><td>${esc(s.name)}</td>
      <td class="att-cell">
        <button class="att-btn P ${st[s.student_id] === "Present" ? "on" : ""}" data-id="${s.student_id}" data-status="Present">Present</button>
        <button class="att-btn A ${st[s.student_id] === "Absent" ? "on" : ""}" data-id="${s.student_id}" data-status="Absent">Absent</button>
      </td></tr>`);
  renderAttReport();
}
function renderAttReport() {
  buildTable($("attReport"), ["Name", "Roll No", "Days", "Present", "Absent", "Attendance %"],
    all(`SELECT s.name, s.roll_no, COUNT(a.att_id) AS days,
                COALESCE(SUM(a.status='Present'),0) AS present,
                COALESCE(SUM(a.status='Absent'),0) AS absent,
                COALESCE(ROUND(100.0*SUM(a.status='Present')/COUNT(a.att_id),1),0) AS pct
         FROM students s LEFT JOIN attendance a ON s.student_id = a.student_id
         GROUP BY s.student_id ORDER BY s.roll_no`),
    (r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.roll_no)}</td><td>${r.days}</td><td>${r.present}</td>
      <td>${r.absent}</td><td class="${r.pct >= 75 ? "pass" : "fail"}">${r.pct}%</td></tr>`);
}
$("attTable").addEventListener("click", (e) => {
  const b = e.target.closest(".att-btn");
  if (!b || !guard("admin", "teacher")) return;
  const date = $("attDate").value;
  if (!date) return toast("Select a date first");
  try {
    run(UPSERT_ATT, [Number(b.dataset.id), date, b.dataset.status]);
    const row = b.closest("tr");
    row.querySelectorAll(".att-btn").forEach((x) => x.classList.toggle("on", x === b));
    renderAttReport();
    toast(`${row.dataset.name}: ${b.dataset.status} ✔`);
  } catch (err) { toast("Error: " + err.message); }
});
$("attDate").addEventListener("change", renderAttendance);
function markEveryone(status) {
  if (!guard("admin", "teacher")) return;
  const date = $("attDate").value;
  if (!date) return toast("Select a date first");
  const students = all("SELECT student_id FROM students");
  if (!students.length) return toast("No students to mark");
  if (!confirm(`Mark all ${students.length} student(s) ${status} for ${date}?`)) return;
  try {
    transaction(() => students.forEach((s) => db.run(UPSERT_ATT, [s.student_id, date, status])));
    renderAttendance();
    toast(`All students marked ${status} ✔`);
  } catch (err) { toast("Error: " + err.message); }
}
$("allPresent").addEventListener("click", () => markEveryone("Present"));
$("allAbsent").addEventListener("click", () => markEveryone("Absent"));

// ---------- users (admin) ----------
// "Link to student": a student login must point to a student record, because that record holds the marks
// and attendance the student sees in "My Profile". Only students who have no login yet are offered.
function renderUsers() {
  const rows = all(`SELECT u.user_id, u.username, u.full_name, u.role, s.roll_no
                    FROM users u LEFT JOIN students s ON u.student_id = s.student_id
                    ORDER BY CASE u.role WHEN 'admin' THEN 1 WHEN 'teacher' THEN 2 ELSE 3 END, u.username`);
  $("userCount").textContent = rows.length;
  buildTable($("userTable"), ["Username", "Name", "Role", "Roll No", "Action"], rows,
    (r) => `<tr><td>${esc(r.username)}</td><td>${esc(r.full_name)}</td>
      <td><span class="role-tag ${esc(r.role)}">${esc(r.role)}</span></td><td>${esc(r.roll_no || "—")}</td>
      <td><button class="btn small" onclick="resetUserPw(${r.user_id})">Reset Password</button>
          <button class="btn small red" onclick="deleteUser(${r.user_id})">Delete</button></td></tr>`);
  const free = all(`SELECT student_id, name, roll_no FROM students
                    WHERE student_id NOT IN (SELECT student_id FROM users WHERE student_id IS NOT NULL) ORDER BY roll_no`);
  setSelect($("ustudent"), `<option value="">${free.length ? "Select student (roll no)..." : "All students already have a login"}</option>` +
    free.map((s) => `<option value="${s.student_id}">${esc(s.roll_no)} - ${esc(s.name)}</option>`).join(""));
  renderRequests();
}
function applyUserRole() {
  const st = $("urole").value === "student";
  $("ustudent").hidden = !st;
  $("userHint").hidden = !st;
}
$("urole").addEventListener("change", applyUserRole);
$("userForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!guard("admin")) return;
  const uname = $("uname").value.trim().toLowerCase();
  const role = $("urole").value;
  const pw = $("upass").value;
  let full = $("ufull").value.trim();
  let sid = null;
  if (!/^[a-z0-9._-]{3,20}$/.test(uname)) return toast("Username: 3-20 chars (a-z, 0-9, . _ -)");
  if (pw.length < 6) return toast("Password must be at least 6 characters");
  if (role !== "student" && !full) return toast("Full name is required");
  if (role === "student") {
    sid = Number($("ustudent").value);
    if (!sid) return toast("Select the student for this login");
    if (all("SELECT 1 FROM users WHERE student_id=?", [sid]).length) return toast("This student already has a login");
    full = full || all("SELECT name FROM students WHERE student_id=?", [sid])[0].name;
  }
  if (all("SELECT 1 FROM signup_requests WHERE username=?", [uname]).length)
    return toast("A signup request with this username is pending - approve or reject it first");
  try {
    run("INSERT INTO users (username, password_hash, role, student_id, full_name) VALUES (?,?,?,?,?)",
        [uname, hashPw(uname, pw), role, sid, full]);
    $("userForm").reset();
    applyUserRole();
    toast("User created ✔");
    renderAll();
  } catch (err) { toast(err.message.includes("UNIQUE") ? "Username already exists!" : "Error: " + err.message); }
});
function resetUserPw(id) {
  if (!guard("admin")) return;
  const u = all("SELECT username FROM users WHERE user_id=?", [id])[0];
  if (!u) return;
  const pw = prompt(`New password for "${u.username}" (min 6 characters):`);
  if (pw === null) return;
  if (pw.length < 6) return toast("Password must be at least 6 characters");
  run("UPDATE users SET password_hash=? WHERE user_id=?", [hashPw(u.username, pw), id]);
  toast("Password updated ✔");
}
function deleteUser(id) {
  if (!guard("admin")) return;
  const u = all("SELECT * FROM users WHERE user_id=?", [id])[0];
  if (!u) return;
  if (id === session.userId) return toast("You cannot delete your own account");
  if (u.role === "admin" && all("SELECT COUNT(*) AS n FROM users WHERE role='admin'")[0].n <= 1)
    return toast("Cannot delete the last admin");
  const own = u.role === "teacher" ? all("SELECT COUNT(*) AS n FROM subjects WHERE teacher_id=?", [id])[0].n : 0;
  if (!confirm(own ? `Delete user "${u.username}"? ${own} subject(s) will become "Not assigned".` : `Delete user "${u.username}"?`)) return;
  transaction(() => {
    if (own) db.run("UPDATE subjects SET teacher_name=NULL WHERE teacher_id=?", [id]);
    db.run("DELETE FROM users WHERE user_id=?", [id]);
  });
  toast("User deleted");
  markFormKey = ""; bulkKey = "";
  renderAll();
}

// ---------- signup requests (admin approves) ----------
function renderRequests() {
  const rows = all(`SELECT r.*, c.course_name FROM signup_requests r
                    LEFT JOIN courses c ON c.course_id = r.course_id ORDER BY r.request_id`);
  $("reqCount").textContent = rows.length;
  $("reqBadge").textContent = rows.length;
  $("reqBadge").hidden = rows.length === 0;
  buildTable($("reqTable"), ["Requested", "Name", "Role", "Username", "Roll No / Course", "Action"], rows,
    (r) => `<tr><td>${esc(r.created_at || "")}</td><td>${esc(r.full_name)}</td>
      <td><span class="role-tag ${esc(r.role)}">${esc(r.role)}</span></td><td>${esc(r.username)}</td>
      <td>${r.role === "student" ? esc(r.roll_no) + " • " + esc(r.course_name || "—") : "—"}</td>
      <td><button class="btn small green" onclick="approveRequest(${r.request_id})">✔ Approve</button>
          <button class="btn small red" onclick="rejectRequest(${r.request_id})">✖ Reject</button></td></tr>`);
}
function approveRequest(id) {
  if (!guard("admin")) return;
  const r = all("SELECT * FROM signup_requests WHERE request_id=?", [id])[0];
  if (!r) return;
  if (all("SELECT 1 FROM users WHERE username=?", [r.username]).length)
    return toast("This username is already taken - reject this request");
  try {
    if (r.role === "teacher") {
      if (!confirm(`Approve teacher "${r.full_name}" (username: ${r.username})?`)) return;
      transaction(() => {
        db.run("INSERT INTO users (username, password_hash, role, student_id, full_name) VALUES (?,?,?,?,?)",
               [r.username, r.password_hash, "teacher", null, r.full_name]);
        db.run("DELETE FROM signup_requests WHERE request_id=?", [id]);
      });
    } else {
      const ex = all("SELECT student_id, name FROM students WHERE roll_no = ? COLLATE NOCASE", [r.roll_no])[0];
      if (ex) {
        if (all("SELECT 1 FROM users WHERE student_id=?", [ex.student_id]).length)
          return toast("This student already has a login - reject this request");
        if (!confirm(`Roll no ${r.roll_no} is already registered for "${ex.name}". Give this login to that student?`)) return;
      } else {
        if (!r.course_id) return toast("Course is missing - reject this request");
        if (!confirm(`Approve student "${r.full_name}" (${r.roll_no}) and add to ${r.course_name || "the course"}?`)) return;
      }
      transaction(() => {
        let sid, name = r.full_name;
        if (ex) { sid = ex.student_id; name = ex.name; }
        else {
          db.run("INSERT INTO students (name, roll_no, email, phone, course_id) VALUES (?,?,?,?,?)",
                 [r.full_name, r.roll_no, r.email || null, r.phone || null, r.course_id]);
          sid = all("SELECT last_insert_rowid() AS id")[0].id;
        }
        db.run("INSERT INTO users (username, password_hash, role, student_id, full_name) VALUES (?,?,?,?,?)",
               [r.username, r.password_hash, "student", sid, name]);
        db.run("DELETE FROM signup_requests WHERE request_id=?", [id]);
      });
    }
    toast(`${r.full_name} approved ✔ - ab login kar sakta hai`);
    markFormKey = ""; bulkKey = "";
    renderAll();
  } catch (err) { toast("Error: " + err.message); }
}
function rejectRequest(id) {
  if (!guard("admin")) return;
  const r = all("SELECT full_name FROM signup_requests WHERE request_id=?", [id])[0];
  if (!r) return;
  if (!confirm(`Reject and delete the request of "${r.full_name}"?`)) return;
  run("DELETE FROM signup_requests WHERE request_id=?", [id]);
  toast("Request rejected");
  renderUsers();
}

// ---------- student summary / profile / report card ----------
function semGroups(marks) {
  const g = {};
  marks.forEach((m) => { (g[m.semester] = g[m.semester] || []).push(m); });
  return Object.keys(g).map(Number).sort((a, b) => a - b).map((sem) => ({
    sem, rows: g[sem], avg: round1(g[sem].reduce((a, m) => a + m.marks, 0) / g[sem].length),
  }));
}
function studentSummary(id) {
  const s = all(`SELECT s.*, c.course_name, c.duration_years FROM students s
                 LEFT JOIN courses c ON s.course_id = c.course_id WHERE s.student_id = ?`, [id])[0];
  if (!s) return null;
  const marks = all(`SELECT m.marks, sb.subject_name, sb.subject_code, ${TEACHER_EXPR} AS teacher_name, sb.semester
                     FROM marks m JOIN subjects sb ON sb.subject_id = m.subject_id
                     WHERE m.student_id = ? ORDER BY sb.semester, sb.subject_name`, [id]);
  const total = marks.reduce((a, m) => a + m.marks, 0);
  const avg = marks.length ? round1(total / marks.length) : null;
  const att = all(`SELECT COUNT(*) AS days, COALESCE(SUM(status='Present'),0) AS present
                   FROM attendance WHERE student_id = ?`, [id])[0];
  const pct = att.days ? round1((100 * att.present) / att.days) : null;
  const ranked = resultRows();
  const idx = ranked.findIndex((r) => r.student_id === id);
  const history = all("SELECT att_date, status FROM attendance WHERE student_id = ? ORDER BY att_date DESC LIMIT 10", [id]);
  return { s, marks, groups: semGroups(marks), total, avg, att, pct, rank: idx >= 0 ? idx + 1 : null, ranked: ranked.length, history };
}

function renderMyProfile() {
  const box = $("profileBox");
  const d = session.studentId ? studentSummary(session.studentId) : null;
  if (!d) { box.innerHTML = '<div class="box"><p>No student record is linked to this login.</p></div>'; return; }
  const { s, marks, groups, avg, pct, rank, ranked, att, history } = d;
  const semHTML = groups.length ? groups.map((g) => `
      <div class="box"><h2>Semester ${g.sem} <span class="count">Average ${g.avg}</span></h2>
        <div class="scroll"><table><thead><tr><th>Code</th><th>Subject</th><th>Teacher</th><th>Marks</th><th>Grade</th></tr></thead><tbody>${
          g.rows.map((m) => `<tr><td>${esc(m.subject_code)}</td><td>${esc(m.subject_name)}</td><td>${esc(m.teacher_name)}</td><td>${m.marks}</td><td>${grade(m.marks)}</td></tr>`).join("")
        }</tbody></table></div></div>`).join("")
    : '<div class="box"><h2>Marks</h2><p class="muted">No marks added yet.</p></div>';
  box.innerHTML = `
    <div class="box">
      <div class="profile-head">
        ${avatar(s, "lg")}
        <div>
          <h2>${esc(s.name)}</h2>
          <p>Roll No: <b>${esc(s.roll_no)}</b> • ${esc(s.course_name)} (${s.duration_years} yrs)</p>
          <p>${esc(s.email || "—")} • ${esc(s.phone || "—")}</p>
        </div>
        <div class="profile-actions"><button class="btn" onclick="openReport(${s.student_id})">🖨 Print Report Card</button></div>
      </div>
    </div>
    <div class="cards">
      <div class="card"><h3>${avg ?? "—"}</h3><p>Average Marks</p></div>
      <div class="card"><h3>${avg === null ? "—" : grade(avg)}</h3><p>Grade</p></div>
      <div class="card"><h3>${rank ? rank + "/" + ranked : "—"}</h3><p>Class Rank</p></div>
      <div class="card"><h3>${pct === null ? "—" : pct + "%"}</h3><p>Attendance</p></div>
    </div>
    <div class="box"><h2>Subject Performance</h2><div class="bars">${barsHTML(marks, "subject_name", "marks", 100)}</div></div>
    ${semHTML}
    <div class="box"><h2>Attendance (${att.present} present of ${att.days} days)</h2><div class="scroll"><table>${
      history.length ? "<thead><tr><th>Date</th><th>Status</th></tr></thead><tbody>" +
        history.map((h) => `<tr><td>${esc(h.att_date)}</td><td class="${h.status === "Present" ? "pass" : "fail"}">${h.status}</td></tr>`).join("") + "</tbody>"
        : "<tr><td>No attendance recorded yet.</td></tr>"}</table></div></div>`;
}

function reportHTML(d) {
  const { s, groups, total, avg, att, pct, rank, ranked } = d;
  const passed = avg !== null && avg >= 40;
  const marksHTML = groups.length ? groups.map((g) => `
    <h3>Semester ${g.sem} <span class="rc-avg">Average: ${g.avg}</span></h3>
    <table>
      <thead><tr><th>#</th><th>Code</th><th>Subject</th><th>Teacher</th><th>Marks (/100)</th><th>Grade</th></tr></thead>
      <tbody>${g.rows.map((m, i) => `<tr><td>${i + 1}</td><td>${esc(m.subject_code)}</td><td>${esc(m.subject_name)}</td><td>${esc(m.teacher_name)}</td><td>${m.marks}</td><td>${grade(m.marks)}</td></tr>`).join("")}</tbody>
    </table>`).join("") : '<h3>Academic Performance</h3><p>No marks recorded.</p>';
  return `
    <div class="rc-head">
      <h1>PRABHAT ENGINEERING COLLEGE</h1>
      <p>Kanpur Dehat, Uttar Pradesh</p>
      <h2 class="rc-title">STUDENT PROGRESS REPORT • Session 2026-27</h2>
    </div>
    <div class="rc-info">
      ${avatar(s, "xl")}
      <table>
        <tr><td>Name</td><td>${esc(s.name)}</td></tr>
        <tr><td>Roll No</td><td>${esc(s.roll_no)}</td></tr>
        <tr><td>Course</td><td>${esc(s.course_name)} (${s.duration_years} yrs)</td></tr>
        <tr><td>Email</td><td>${esc(s.email || "—")}</td></tr>
        <tr><td>Phone</td><td>${esc(s.phone || "—")}</td></tr>
      </table>
    </div>
    ${marksHTML}
    <div class="rc-summary">
      <div><b>${groups.length ? total : "—"}</b><span>Total Marks</span></div>
      <div><b>${avg ?? "—"}</b><span>Average</span></div>
      <div><b>${rank ? rank + " / " + ranked : "—"}</b><span>Class Rank</span></div>
      <div><b>${pct === null ? "—" : pct + "%"}</b><span>Attendance (${att.present}/${att.days})</span></div>
    </div>
    ${avg === null ? "" : `<div class="rc-result" style="color:${passed ? "#15803d" : "#b91c1c"} !important">Result: ${passed ? "PASS" : "FAIL"} • Grade ${grade(avg)}</div>`}
    <div class="rc-sign"><span>Class Teacher</span><span>Principal</span></div>
    <p class="rc-foot">Generated on ${new Date().toLocaleDateString("en-IN")} • Prabhat Engineering College, Kanpur Dehat</p>`;
}
function openReport(id) {
  if (!session) return;
  if (session.role === "student" && id !== session.studentId) { toast("Not allowed for your role"); return; }
  const d = studentSummary(id);
  if (!d) return toast("Student not found");
  $("reportCard").innerHTML = reportHTML(d);
  $("reportModal").hidden = false;
}
$("closeReport").addEventListener("click", () => ($("reportModal").hidden = true));
$("printReport").addEventListener("click", () => window.print());
$("reportModal").addEventListener("click", (e) => { if (e.target.id === "reportModal") $("reportModal").hidden = true; });

// ---------- courses (admin) ----------
$("courseForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!guard("admin")) return;
  try {
    run("INSERT INTO courses (course_name, duration_years) VALUES (?,?)",
        [$("cname").value.trim(), Number($("cyears").value)]);
    $("courseForm").reset();
    toast("Course added ✔");
    renderAll();
  } catch (err) { toast(err.message.includes("UNIQUE") ? "Course already exists!" : "Error: " + err.message); }
});
function deleteCourse(id) {
  if (!guard("admin")) return;
  const n = all("SELECT COUNT(*) AS n FROM students WHERE course_id=?", [id])[0].n;
  if (n > 0) return toast("Cannot delete: " + n + " student(s) are in this course");
  const k = all("SELECT COUNT(*) AS n FROM subjects WHERE course_id=?", [id])[0].n;
  if (k > 0) return toast("Cannot delete: " + k + " subject(s) belong to this course. Delete them first");
  if (!confirm("Delete this course?")) return;
  run("DELETE FROM courses WHERE course_id=?", [id]);
  toast("Course deleted");
  renderAll();
}

// ---------- students (admin write, teacher read) ----------
function resizeImage(file, size = 200) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const s = Math.min(img.width, img.height);
      c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Not a valid image")); };
    img.src = url;
  });
}
function showPhotoPreview(photo) {
  const name = $("sname").value || "?";
  $("photoPreview").innerHTML = avatar({ photo, name });
}
$("sphoto").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) { toast("Please choose an image file"); e.target.value = ""; return; }
  if (file.size > 8 * 1024 * 1024) { toast("Image is too large (max 8 MB)"); e.target.value = ""; return; }
  try {
    pendingPhoto = await resizeImage(file);
    showPhotoPreview(pendingPhoto);
  } catch (err) { toast(err.message); }
  e.target.value = "";
});
$("removePhoto").addEventListener("click", () => { pendingPhoto = ""; showPhotoPreview(""); });
$("sname").addEventListener("input", () => { if (!pendingPhoto) showPhotoPreview(pendingPhoto === undefined ? currentEditPhoto : ""); });

$("studentForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!guard("admin")) return;
  const id = $("sid").value;
  const vals = [$("sname").value.trim(), $("sroll").value.trim(), $("semail").value.trim(),
                $("sphone").value.trim(), Number($("scourse").value)];
  if (!vals[0] || !vals[1]) return toast("Name and Roll No are required");
  try {
    if (id) {
      const changePhoto = pendingPhoto !== undefined;
      run(`UPDATE students SET name=?, roll_no=?, email=?, phone=?, course_id=?${changePhoto ? ", photo=?" : ""} WHERE student_id=?`,
          [...vals, ...(changePhoto ? [pendingPhoto || null] : []), Number(id)]);
      toast("Student updated ✔");
    } else {
      run("INSERT INTO students (name, roll_no, email, phone, course_id, photo) VALUES (?,?,?,?,?,?)",
          [...vals, pendingPhoto || null]);
      let msg = "Student added ✔";
      if ($("makeLogin").checked) {
        const sid = all("SELECT student_id FROM students WHERE roll_no=?", [vals[1]])[0].student_id;
        const uname = vals[1].toLowerCase().replace(/\s+/g, "");
        if (all("SELECT 1 FROM users WHERE username=?", [uname]).length) {
          msg += " (login not created: username already taken)";
        } else {
          run("INSERT INTO users (username, password_hash, role, student_id, full_name) VALUES (?,?,?,?,?)",
              [uname, hashPw(uname, DEFAULT_STUDENT_PASSWORD), "student", sid, vals[0]]);
          msg += ` Login: ${uname} / ${DEFAULT_STUDENT_PASSWORD}`;
        }
      }
      toast(msg);
    }
    resetStudentForm();
    markFormKey = ""; bulkKey = "";
    renderAll();
  } catch (err) {
    toast(err.message.includes("UNIQUE") ? "Roll No already exists!" : "Error: " + err.message);
  }
});
function resetStudentForm() {
  $("studentForm").reset();
  $("sid").value = "";
  pendingPhoto = undefined;
  currentEditPhoto = "";
  showPhotoPreview("");
  $("makeLoginWrap").hidden = false;
  $("formTitle").textContent = "Add Student";
}
$("cancelEdit").addEventListener("click", resetStudentForm);

function editStudent(id) {
  if (!guard("admin")) return;
  const s = all("SELECT * FROM students WHERE student_id=?", [id])[0];
  if (!s) return;
  $("sid").value = s.student_id;
  $("sname").value = s.name;
  $("sroll").value = s.roll_no;
  $("semail").value = s.email || "";
  $("sphone").value = s.phone || "";
  $("scourse").value = s.course_id;
  pendingPhoto = undefined;
  currentEditPhoto = s.photo || "";
  showPhotoPreview(currentEditPhoto);
  $("makeLoginWrap").hidden = true;
  $("formTitle").textContent = "Edit Student";
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function deleteStudent(id) {
  if (!guard("admin")) return;
  if (!confirm("Delete this student with all marks, attendance and login?")) return;
  run("DELETE FROM students WHERE student_id=?", [id]);
  if ($("sid").value == id) resetStudentForm();
  markFormKey = ""; bulkKey = "";
  toast("Student deleted");
  renderAll();
}
// search re-renders only on typing ("input"); a "change" listener would re-render on blur
// and swallow the click on Edit/Delete buttons.
$("search").addEventListener("input", renderStudents);
$("filterCourse").addEventListener("change", renderStudents);
$("sortBy").addEventListener("change", renderStudents);
$("exportStudents").addEventListener("click", () => {
  if (!guard("admin", "teacher")) return;
  const rows = studentQuery();
  if (!rows.length) return toast("Nothing to export");
  download("students.csv",
    toCSV(["ID", "Name", "Roll No", "Email", "Phone", "Course"],
      rows.map((r) => [r.student_id, r.name, r.roll_no, r.email, r.phone, r.course_name])),
    "text/csv;charset=utf-8");
  toast("students.csv downloaded");
});

// ---------- header menu (three lines): change password + logout ----------
function closeMenu() { $("menuDrop").hidden = true; $("menuBtn").setAttribute("aria-expanded", "false"); }
$("menuBtn").addEventListener("click", (e) => {
  e.stopPropagation();
  const open = $("menuDrop").hidden;
  $("menuDrop").hidden = !open;
  $("menuBtn").setAttribute("aria-expanded", String(open));
});
document.addEventListener("click", (e) => { if (!e.target.closest(".menu-wrap")) closeMenu(); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { closeMenu(); $("pwModal").hidden = true; $("reportModal").hidden = true; $("signupModal").hidden = true; }
});
$("menuPw").addEventListener("click", () => {
  closeMenu();
  if (!session) return;
  $("accountInfo").textContent = `Logged in as ${session.username} (${session.role})`;
  $("pwForm").reset();
  $("pwModal").hidden = false;
  $("pwOld").focus();
});
$("menuLogout").addEventListener("click", () => { closeMenu(); logout(); });
$("pwCancel").addEventListener("click", () => ($("pwModal").hidden = true));
$("pwModal").addEventListener("click", (e) => { if (e.target.id === "pwModal") $("pwModal").hidden = true; });
$("pwForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!session) return;
  const u = all("SELECT * FROM users WHERE user_id=?", [session.userId])[0];
  if (!u || u.password_hash !== hashPw(u.username, $("pwOld").value)) return toast("Current password is wrong");
  if ($("pwNew").value.length < 6) return toast("New password must be at least 6 characters");
  if ($("pwNew").value !== $("pwNew2").value) return toast("New passwords do not match");
  run("UPDATE users SET password_hash=? WHERE user_id=?", [hashPw(u.username, $("pwNew").value), u.user_id]);
  $("pwForm").reset();
  $("pwModal").hidden = true;
  toast("Password changed ✔");
});

// ================= v6: Fees, Timetable, Exams =================
// Fees      : admin adds fees (one student / a whole course / everyone) and records payments; a student sees only his own.
// Timetable : admin builds the weekly slots (clash-checked); teacher sees own classes; student sees his course + semester.
// Exams     : admin schedules exams (clash-checked); teacher sees own subjects; student sees his course + semester.
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_NAMES = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };
const PAY_MODES = ["Cash", "UPI", "Card", "Bank Transfer", "Cheque"];
const EXAM_TYPES = ["Mid Term", "Final", "Practical"];
const inr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + "T00:00:00"));
const validTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const overlaps = (aS, aE, bS, bE) => aS < bE && aE > bS;     // "HH:MM" strings compare correctly
function fmtTime(t) {
  const [h, m] = t.split(":").map(Number);
  return `${(h % 12) || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
function fmtDate(d) {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(y, m - 1, dd).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}
function dayShort(d) {
  const [y, m, dd] = d.split("-").map(Number);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(y, m - 1, dd).getDay()];
}
function daysBetween(a, b) {
  const [y1, m1, d1] = a.split("-").map(Number), [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5);
}
const pill = (text, cls) => `<span class="pill ${cls || String(text).toLowerCase()}">${esc(text)}</span>`;
const receiptNo = (id) => "RCPT-" + String(id).padStart(5, "0");

// ---------- fees ----------
function feeRows(studentId) {
  const rows = all(`SELECT f.fee_id, f.title, f.amount, f.due_date, s.student_id, s.name, s.roll_no,
        COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.fee_id = f.fee_id), 0) AS paid
      FROM fees f JOIN students s ON s.student_id = f.student_id
      ${studentId ? "WHERE f.student_id = ?" : ""}`, studentId ? [studentId] : []);
  const t = todayStr();
  rows.forEach((r) => {
    r.balance = r.amount - r.paid;
    r.status = r.balance <= 0 ? "Paid" : r.due_date < t ? "Overdue" : r.paid > 0 ? "Partial" : "Pending";
  });
  rows.sort((a, b) => (a.balance > 0 ? 0 : 1) - (b.balance > 0 ? 0 : 1) || a.due_date.localeCompare(b.due_date) || a.roll_no.localeCompare(b.roll_no));
  return rows;
}
function renderFees() {
  const isStudent = session.role === "student";
  const sid = isStudent ? session.studentId : null;
  if (isStudent && !sid) {
    $("feeCards").innerHTML = "";
    $("feeTable").innerHTML = "<tr><td>No student record is linked to this login.</td></tr>";
    $("payTable").innerHTML = "";
    return;
  }
  if (!isStudent) {
    const courses = all("SELECT course_id, course_name FROM courses ORDER BY course_name");
    const studs = all("SELECT student_id, roll_no, name FROM students ORDER BY roll_no");
    setSelect($("feeTarget"), '<option value="">Fee for...</option><option value="all">All students</option>' +
      '<optgroup label="Whole course">' + courses.map((c) => `<option value="c:${c.course_id}">All ${esc(c.course_name)} students</option>`).join("") + "</optgroup>" +
      '<optgroup label="Single student">' + studs.map((s) => `<option value="s:${s.student_id}">${esc(s.roll_no)} - ${esc(s.name)}</option>`).join("") + "</optgroup>");
    setSelect($("payMode"), PAY_MODES.map((m) => `<option>${m}</option>`).join(""));
    if (!$("payDate").value) $("payDate").value = todayStr();
  }
  const rows = feeRows(sid);
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  const overdue = rows.filter((r) => r.status === "Overdue");
  $("feeCards").innerHTML = `
    <div class="card"><h3>${inr(sum("amount"))}</h3><p>Total Fees</p></div>
    <div class="card"><h3>${inr(sum("paid"))}</h3><p>Paid</p></div>
    <div class="card"><h3>${inr(sum("balance"))}</h3><p>Balance Due</p></div>
    <div class="card"><h3>${overdue.length}</h3><p>Overdue</p></div>`;

  if (!isStudent) {
    const unpaid = rows.filter((r) => r.balance > 0);
    setSelect($("payFee"), '<option value="">Select pending fee...</option>' + unpaid.map((r) =>
      `<option value="${r.fee_id}">${esc(r.roll_no)} - ${esc(r.name)} • ${esc(r.title)} (due ${inr(r.balance)})</option>`).join(""));
  }
  const q = $("feeSearch").value.trim().toLowerCase();
  const st = $("feeStatus").value;
  const shown = rows.filter((r) => (!st || r.status === st) &&
    (!q || (r.name + " " + r.roll_no + " " + r.title).toLowerCase().includes(q)));
  $("feeCount").textContent = shown.length;
  const headers = isStudent ? ["Fee", "Amount", "Paid", "Balance", "Due Date", "Status"]
    : ["Student", "Fee", "Amount", "Paid", "Balance", "Due Date", "Status", "Action"];
  buildTable($("feeTable"), headers, shown, (r) => {
    const cells = [esc(r.title), inr(r.amount), inr(r.paid), inr(r.balance), esc(fmtDate(r.due_date)), pill(r.status)];
    if (isStudent) return "<tr>" + cells.map((c) => `<td>${c}</td>`).join("") + "</tr>";
    return `<tr><td>${esc(r.roll_no)} - ${esc(r.name)}</td>` + cells.map((c) => `<td>${c}</td>`).join("") +
      `<td>${r.balance > 0 ? `<button class="btn small" onclick="payFor(${r.fee_id})">Pay</button>` : ""}
       <button class="btn small red" onclick="deleteFee(${r.fee_id})">Delete</button></td></tr>`;
  });

  const pays = all(`SELECT p.payment_id, p.amount, p.paid_on, p.mode, f.title, s.name, s.roll_no
      FROM fee_payments p JOIN fees f ON f.fee_id = p.fee_id JOIN students s ON s.student_id = f.student_id
      ${sid ? "WHERE s.student_id = ?" : ""} ORDER BY p.paid_on DESC, p.payment_id DESC LIMIT 100`, sid ? [sid] : []);
  const ph = isStudent ? ["Receipt", "Date", "Fee", "Amount", "Mode", "Action"] : ["Receipt", "Date", "Student", "Fee", "Amount", "Mode", "Action"];
  buildTable($("payTable"), ph, pays, (p) => {
    const mid = isStudent ? [esc(p.title)] : [esc(p.roll_no) + " - " + esc(p.name), esc(p.title)];
    return `<tr><td>${receiptNo(p.payment_id)}</td><td>${esc(fmtDate(p.paid_on))}</td>` + mid.map((c) => `<td>${c}</td>`).join("") +
      `<td>${inr(p.amount)}</td><td>${esc(p.mode)}</td>
       <td><button class="btn small" onclick="openReceipt(${p.payment_id})">🖨 Receipt</button>
       ${isStudent ? "" : `<button class="btn small red" onclick="deletePayment(${p.payment_id})">Delete</button>`}</td></tr>`;
  });
}
function payFor(feeId) {            // "Pay" button in the fee table: fill the payment form
  if (!guard("admin")) return;
  const r = feeRows(null).find((x) => x.fee_id === feeId);
  if (!r) return;
  $("payFee").value = String(feeId);
  $("payAmount").value = r.balance;
  $("payAmount").focus();
  $("payBox").scrollIntoView({ behavior: "smooth", block: "center" });
}
$("payFee").addEventListener("change", () => {
  const r = feeRows(null).find((x) => String(x.fee_id) === $("payFee").value);
  $("payAmount").value = r ? r.balance : "";
});
$("feeForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!guard("admin")) return;
  const target = $("feeTarget").value, title = $("feeTitle").value.trim();
  const amount = Number($("feeAmount").value), due = $("feeDue").value;
  if (!target) return toast("Select who this fee is for");
  if (!title) return toast("Fee title is required");
  if (!Number.isInteger(amount) || amount < 1 || amount > 1000000) return toast("Amount must be a whole number between 1 and 10,00,000");
  if (!validDate(due)) return toast("Select a valid due date");
  let ids;
  if (target === "all") ids = all("SELECT student_id FROM students");
  else if (target.startsWith("c:")) ids = all("SELECT student_id FROM students WHERE course_id=?", [Number(target.slice(2))]);
  else ids = all("SELECT student_id FROM students WHERE student_id=?", [Number(target.slice(2))]);
  if (!ids.length) return toast("No students found for this selection");
  let added = 0;
  transaction(() => ids.forEach((r) => {
    db.run("INSERT OR IGNORE INTO fees (student_id, title, amount, due_date) VALUES (?,?,?,?)", [r.student_id, title, amount, due]);
    added += db.getRowsModified();
  }));
  if (!added) return toast("This fee already exists for the selected student(s)");
  $("feeTitle").value = ""; $("feeAmount").value = "";
  toast(`Fee added for ${added} student(s)` + (added < ids.length ? ` (${ids.length - added} already had it)` : "") + " ✔");
  renderAll();
});
$("payForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!guard("admin")) return;
  const f = feeRows(null).find((x) => String(x.fee_id) === $("payFee").value);
  const amt = Number($("payAmount").value), mode = $("payMode").value, date = $("payDate").value;
  if (!f) return toast("Select a pending fee");
  if (f.balance <= 0) return toast("This fee is already fully paid");
  if (!Number.isInteger(amt) || amt < 1) return toast("Enter a valid amount (whole rupees)");
  if (amt > f.balance) return toast(`Amount is more than the balance (${inr(f.balance)})`);
  if (!PAY_MODES.includes(mode)) return toast("Select a payment mode");
  if (!validDate(date) || date > todayStr()) return toast("Payment date cannot be empty or in the future");
  run("INSERT INTO fee_payments (fee_id, amount, paid_on, mode) VALUES (?,?,?,?)", [f.fee_id, amt, date, mode]);
  const id = all("SELECT MAX(payment_id) AS id FROM fee_payments")[0].id;
  $("payAmount").value = "";
  toast(`Payment saved ✔ ${receiptNo(id)}`);
  renderAll();
});
function deleteFee(id) {
  if (!guard("admin")) return;
  const r = feeRows(null).find((x) => x.fee_id === id);
  if (!r) return;
  if (!confirm(`Delete fee "${r.title}" of ${r.name}?` + (r.paid ? ` Its ${inr(r.paid)} payment record(s) will also be deleted.` : ""))) return;
  run("DELETE FROM fees WHERE fee_id=?", [id]);
  toast("Fee deleted");
  renderAll();
}
function deletePayment(id) {
  if (!guard("admin")) return;
  if (!confirm("Delete this payment record? The fee balance will go back up.")) return;
  run("DELETE FROM fee_payments WHERE payment_id=?", [id]);
  toast("Payment deleted");
  renderAll();
}
function openReceipt(id) {
  if (!session) return;
  const p = all(`SELECT p.*, f.title, f.amount AS fee_amount, s.student_id, s.name, s.roll_no, c.course_name,
        (SELECT COALESCE(SUM(x.amount),0) FROM fee_payments x WHERE x.fee_id = f.fee_id) AS paid_total
      FROM fee_payments p JOIN fees f ON f.fee_id = p.fee_id JOIN students s ON s.student_id = f.student_id
      JOIN courses c ON c.course_id = s.course_id WHERE p.payment_id = ?`, [id])[0];
  if (!p) return toast("Receipt not found");
  if (session.role === "student" && p.student_id !== session.studentId) return toast("Not allowed for your role");
  if (session.role === "teacher") return toast("Not allowed for your role");
  $("reportCard").innerHTML = `
    <div class="rc-head">
      <h1>PRABHAT ENGINEERING COLLEGE</h1>
      <p>Kanpur Dehat, Uttar Pradesh</p>
      <h2 class="rc-title">FEE RECEIPT</h2>
    </div>
    <div class="rc-info"><table>
      <tr><td>Receipt No</td><td>${receiptNo(p.payment_id)}</td></tr>
      <tr><td>Date</td><td>${esc(fmtDate(p.paid_on))}</td></tr>
      <tr><td>Student</td><td>${esc(p.name)} (${esc(p.roll_no)})</td></tr>
      <tr><td>Course</td><td>${esc(p.course_name)}</td></tr>
      <tr><td>Fee</td><td>${esc(p.title)}</td></tr>
      <tr><td>Amount Paid</td><td><b>${inr(p.amount)}</b></td></tr>
      <tr><td>Payment Mode</td><td>${esc(p.mode)}</td></tr>
      <tr><td>Total Fee / Paid so far</td><td>${inr(p.fee_amount)} / ${inr(p.paid_total)}</td></tr>
      <tr><td>Balance</td><td>${inr(p.fee_amount - p.paid_total)}</td></tr>
    </table></div>
    <div class="rc-sign"><span>Received by (Accounts)</span><span>Principal</span></div>
    <p class="rc-foot">Generated on ${new Date().toLocaleDateString("en-IN")} • Prabhat Engineering College, Kanpur Dehat</p>`;
  $("reportModal").hidden = false;
}
["input", "change"].forEach((ev) => { $("feeSearch").addEventListener(ev, renderFees); $("feeStatus").addEventListener(ev, renderFees); });
$("feeCsv").addEventListener("click", () => {
  if (!guard("admin")) return;
  const rows = feeRows(null);
  download("fees.csv", toCSV(["Roll No", "Name", "Fee", "Amount", "Paid", "Balance", "Due Date", "Status"],
    rows.map((r) => [r.roll_no, r.name, r.title, r.amount, r.paid, r.balance, r.due_date, r.status])), "text/csv");
});

// ---------- shared helpers for timetable / exams ----------
function subjectOptions(courseId, sem, placeholder) {
  if (!courseId || !sem) return `<option value="">${placeholder}</option>`;
  const subs = all("SELECT subject_id, subject_name, subject_code FROM subjects WHERE course_id=? AND semester=? ORDER BY subject_name", [courseId, sem]);
  return `<option value="">${subs.length ? placeholder : "No subjects in this semester"}</option>` +
    subs.map((s) => `<option value="${s.subject_id}">${esc(s.subject_name)} (${esc(s.subject_code)})</option>`).join("");
}
function syncSchedForm(p) {          // admin form: course -> semester (by course duration) -> subject
  const courses = all("SELECT course_id, course_name FROM courses ORDER BY course_name");
  setSelect($(p + "Course"), '<option value="">Select Course</option>' +
    courses.map((c) => `<option value="${c.course_id}">${esc(c.course_name)}</option>`).join(""));
  const cid = Number($(p + "Course").value) || 0;
  setSelect($(p + "Sem"), cid ? semOptions("Select Semester", courseSemesters(cid)) : '<option value="">Select Semester</option>');
  const sem = Number($(p + "Sem").value) || 0;
  setSelect($(p + "Subject"), subjectOptions(cid, sem, "Select Subject"));
}
["tt", "ex"].forEach((p) => {
  $(p + "Course").addEventListener("change", () => syncSchedForm(p));
  $(p + "Sem").addEventListener("change", () => syncSchedForm(p));
  $(p + "ViewCourse").addEventListener("change", () => { delete $(p + "ViewSem").dataset.inited; p === "tt" ? renderTimetable() : renderExams(); });
  $(p + "ViewSem").addEventListener("change", () => (p === "tt" ? renderTimetable() : renderExams()));
});
// which semester to show first: a student's latest semester with marks, otherwise the first one that has entries
function defaultSem(p, courseId) {
  if (session.role === "student" && session.studentId) {
    const m = all(`SELECT MAX(sb.semester) AS m FROM marks mk JOIN subjects sb ON sb.subject_id = mk.subject_id
                   WHERE mk.student_id = ? AND sb.course_id = ?`, [session.studentId, courseId])[0].m;
    if (m) return m;
  }
  const tbl = p === "tt" ? "timetable" : "exams";
  const m = all(`SELECT MIN(sb.semester) AS m FROM ${tbl} x JOIN subjects sb ON sb.subject_id = x.subject_id WHERE sb.course_id = ?`, [courseId])[0].m;
  return m || 1;
}
// reads / draws the course + semester filter above the list. Returns null when there is nothing to show.
function setupView(p) {
  const role = session.role, cSel = $(p + "ViewCourse"), sSel = $(p + "ViewSem");
  let courseId = null;
  if (role === "student") {
    const st = all("SELECT course_id FROM students WHERE student_id=?", [session.studentId || 0])[0];
    if (!st) return null;
    cSel.hidden = true;
    courseId = st.course_id;
  } else {
    const courses = all("SELECT course_id, course_name FROM courses ORDER BY course_name");
    cSel.hidden = false;
    setSelect(cSel, (role === "teacher" ? '<option value="mine">My classes (all courses)</option>' : "") +
      courses.map((c) => `<option value="${c.course_id}">${esc(c.course_name)}</option>`).join(""));
    if (!cSel.value) return null;
    if (cSel.value !== "mine") courseId = Number(cSel.value);
    else if (!cSel.dataset.chosen) cSel.dataset.chosen = "1";
  }
  const mine = courseId === null;
  sSel.hidden = mine;
  if (mine) return { mine: true };
  const fresh = !sSel.dataset.inited;
  setSelect(sSel, semOptions(null, courseSemesters(courseId)));
  if (fresh) { sSel.value = String(defaultSem(p, courseId)); sSel.dataset.inited = "1"; }
  return { mine: false, courseId, sem: Number(sSel.value) || 1 };
}
function resetViews() {              // called on login so a new user starts from fresh defaults
  ["tt", "ex"].forEach((p) => {
    $(p + "ViewCourse").innerHTML = ""; $(p + "ViewSem").innerHTML = "";
    delete $(p + "ViewSem").dataset.inited;
    ["Course", "Sem", "Subject"].forEach((k) => ($(p + k).innerHTML = ""));
  });
}

// ---------- timetable ----------
function renderTimetable() {
  const admin = session.role === "admin";
  if (admin) syncSchedForm("tt");
  const v = setupView("tt");
  const grid = $("ttGrid");
  $("ttTitle").textContent = session.role === "teacher" ? "My Weekly Timetable" : session.role === "student" ? "My Weekly Timetable" : "Weekly Timetable";
  if (!v) { grid.innerHTML = '<p class="muted">Nothing to show yet.</p>'; $("ttCount").textContent = 0; return; }
  const rows = all(`SELECT t.slot_id, t.day, t.start_time, t.end_time, t.room, sb.subject_name, sb.subject_code, sb.semester,
        c.course_name, ${TEACHER_EXPR} AS teacher
      FROM timetable t JOIN subjects sb ON sb.subject_id = t.subject_id JOIN courses c ON c.course_id = sb.course_id
      WHERE ${v.mine ? "sb.teacher_id = ?" : "sb.course_id = ? AND sb.semester = ?"}
      ORDER BY t.start_time`, v.mine ? [session.userId] : [v.courseId, v.sem]);
  $("ttCount").textContent = rows.length + (rows.length === 1 ? " class / week" : " classes / week");
  const todayDay = dayShort(todayStr());
  grid.innerHTML = DAYS.map((d) => {
    const list = rows.filter((r) => r.day === d);
    return `<div class="tt-day${d === todayDay ? " today" : ""}"><h3>${DAY_NAMES[d]}${d === todayDay ? " <em>Today</em>" : ""}</h3>` +
      (list.length ? list.map((r) => `
        <div class="slot"><b>${fmtTime(r.start_time)} – ${fmtTime(r.end_time)}</b>
          <span class="slot-sub">${esc(r.subject_name)} <small>(${esc(r.subject_code)})</small></span>
          <small>${esc(r.teacher)}${r.room ? " • Room " + esc(r.room) : ""}</small>
          ${v.mine ? `<small>${esc(r.course_name)} • Sem ${r.semester}</small>` : ""}
          ${admin ? `<button class="slot-del" title="Delete this slot" aria-label="Delete slot" onclick="deleteSlot(${r.slot_id})">✕</button>` : ""}
        </div>`).join("") : '<p class="tt-free">No classes</p>') + "</div>";
  }).join("");
}
$("ttForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!guard("admin")) return;
  const sid = Number($("ttSubject").value), day = $("ttDay").value;
  const a = $("ttStart").value, b = $("ttEnd").value, room = $("ttRoom").value.trim();
  const sb = all("SELECT * FROM subjects WHERE subject_id=?", [sid])[0];
  if (!sb) return toast("Select course, semester and subject");
  if (!DAYS.includes(day)) return toast("Select a day");
  if (!validTime(a) || !validTime(b)) return toast("Enter valid start and end times");
  if (b <= a) return toast("End time must be after start time");
  const clash = all(`SELECT t.start_time, t.end_time, t.room, s2.subject_name, s2.course_id, s2.semester, s2.teacher_id
      FROM timetable t JOIN subjects s2 ON s2.subject_id = t.subject_id WHERE t.day = ?`, [day])
    .filter((t) => overlaps(a, b, t.start_time, t.end_time));
  for (const t of clash) {
    const when = `${fmtTime(t.start_time)}-${fmtTime(t.end_time)}`;
    if (t.course_id === sb.course_id && t.semester === sb.semester) return toast(`Clash: this class already has "${t.subject_name}" at ${when}`);
    if (sb.teacher_id && t.teacher_id === sb.teacher_id) return toast(`Clash: the teacher is already teaching "${t.subject_name}" at ${when}`);
    if (room && t.room && t.room.toLowerCase() === room.toLowerCase()) return toast(`Clash: room ${t.room} is already used at ${when}`);
  }
  run("INSERT INTO timetable (subject_id, day, start_time, end_time, room) VALUES (?,?,?,?,?)", [sid, day, a, b, room || null]);
  // show what was just added
  const cv = $("ttViewCourse");
  if (cv && !cv.hidden) { cv.value = String(sb.course_id); $("ttViewSem").dataset.inited = "1"; setSelect($("ttViewSem"), semOptions(null, courseSemesters(sb.course_id))); $("ttViewSem").value = String(sb.semester); }
  $("ttRoom").value = "";
  toast("Class slot added ✔");
  renderAll();
});
function deleteSlot(id) {
  if (!guard("admin")) return;
  if (!confirm("Delete this class slot?")) return;
  run("DELETE FROM timetable WHERE slot_id=?", [id]);
  toast("Slot deleted");
  renderAll();
}

// ---------- exams ----------
function examStatus(r) {
  const t = todayStr();
  if (r.exam_date < t) return ["Completed", "done"];
  if (r.exam_date === t) return ["Today", "today"];
  const n = daysBetween(t, r.exam_date);
  return [n === 1 ? "Tomorrow" : `In ${n} days`, "upcoming"];
}
function renderExams() {
  const admin = session.role === "admin";
  if (admin) syncSchedForm("ex");
  const v = setupView("ex");
  if (!v) { buildTable($("exTable"), ["Exam"], [], () => ""); $("exCount").textContent = 0; return; }
  const rows = all(`SELECT x.exam_id, x.exam_type, x.exam_date, x.start_time, x.end_time, x.room,
        sb.subject_name, sb.subject_code, sb.semester, c.course_name
      FROM exams x JOIN subjects sb ON sb.subject_id = x.subject_id JOIN courses c ON c.course_id = sb.course_id
      WHERE ${v.mine ? "sb.teacher_id = ?" : "sb.course_id = ? AND sb.semester = ?"}
      ORDER BY x.exam_date, x.start_time`, v.mine ? [session.userId] : [v.courseId, v.sem]);
  $("exCount").textContent = rows.length;
  const headers = ["Date", "Time", "Subject", "Type", "Room"].concat(v.mine ? ["Course"] : [], ["Status"], admin ? ["Action"] : []);
  buildTable($("exTable"), headers, rows, (r) => {
    const [txt, cls] = examStatus(r);
    return `<tr><td>${esc(fmtDate(r.exam_date))} <small class="muted">(${dayShort(r.exam_date)})</small></td>
      <td>${fmtTime(r.start_time)} – ${fmtTime(r.end_time)}</td>
      <td>${esc(r.subject_name)} <small class="muted">(${esc(r.subject_code)})</small></td>
      <td>${esc(r.exam_type)}</td><td>${esc(r.room || "—")}</td>
      ${v.mine ? `<td>${esc(r.course_name)} • Sem ${r.semester}</td>` : ""}
      <td>${pill(txt, cls)}</td>
      ${admin ? `<td><button class="btn small red" onclick="deleteExam(${r.exam_id})">Delete</button></td>` : ""}</tr>`;
  });
}
$("exForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!guard("admin")) return;
  const sid = Number($("exSubject").value), type = $("exType").value, date = $("exDate").value;
  const a = $("exStart").value, b = $("exEnd").value, room = $("exRoom").value.trim();
  const sb = all("SELECT * FROM subjects WHERE subject_id=?", [sid])[0];
  if (!sb) return toast("Select course, semester and subject");
  if (!EXAM_TYPES.includes(type)) return toast("Select exam type");
  if (!validDate(date)) return toast("Select the exam date");
  if (!validTime(a) || !validTime(b)) return toast("Enter valid start and end times");
  if (b <= a) return toast("End time must be after start time");
  if (all("SELECT 1 FROM exams WHERE subject_id=? AND exam_type=?", [sid, type]).length)
    return toast(`${type} exam is already scheduled for this subject`);
  const clash = all(`SELECT x.start_time, x.end_time, x.room, s2.subject_name, s2.course_id, s2.semester
      FROM exams x JOIN subjects s2 ON s2.subject_id = x.subject_id WHERE x.exam_date = ?`, [date])
    .filter((x) => overlaps(a, b, x.start_time, x.end_time));
  for (const x of clash) {
    const when = `${fmtTime(x.start_time)}-${fmtTime(x.end_time)}`;
    if (x.course_id === sb.course_id && x.semester === sb.semester) return toast(`Clash: this class already has "${x.subject_name}" exam at ${when}`);
    if (room && x.room && x.room.toLowerCase() === room.toLowerCase()) return toast(`Clash: ${x.room} is already used at ${when}`);
  }
  run("INSERT INTO exams (subject_id, exam_type, exam_date, start_time, end_time, room) VALUES (?,?,?,?,?,?)", [sid, type, date, a, b, room || null]);
  const cv = $("exViewCourse");
  if (cv && !cv.hidden) { cv.value = String(sb.course_id); $("exViewSem").dataset.inited = "1"; setSelect($("exViewSem"), semOptions(null, courseSemesters(sb.course_id))); $("exViewSem").value = String(sb.semester); }
  $("exRoom").value = "";
  toast("Exam scheduled ✔");
  renderAll();
});
function deleteExam(id) {
  if (!guard("admin")) return;
  if (!confirm("Delete this exam from the schedule?")) return;
  run("DELETE FROM exams WHERE exam_id=?", [id]);
  toast("Exam deleted");
  renderAll();
}

// ---------- tabs ----------
function openPage(name) {
  const tab = document.querySelector(`.tab[data-page="${name}"]`);
  if (!tab || !session || !tab.dataset.roles.split(",").includes(session.role)) return;
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.page === name));
  document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.id === name));
  if (tab.scrollIntoView) tab.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  renderAll();
}
document.querySelectorAll(".tab").forEach((btn) => btn.addEventListener("click", () => openPage(btn.dataset.page)));

// ---------- theme ----------
function applyTheme(t) {
  document.body.classList.toggle("dark", t === "dark");
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = t === "dark" ? "#14172b" : "#4f46e5";
}
let savedTheme = null;
try { savedTheme = localStorage.getItem("sms_theme"); } catch (e) {}
applyTheme(savedTheme || (window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
function toggleTheme() {
  const dark = !document.body.classList.contains("dark");
  applyTheme(dark ? "dark" : "light");
  try { localStorage.setItem("sms_theme", dark ? "dark" : "light"); } catch (e) {}
}
$("themeBtn").addEventListener("click", toggleTheme);
$("themeBtn2").addEventListener("click", toggleTheme);

// ---------- login / logout ----------
function startSession(u, page) {
  session = { userId: u.user_id, username: u.username, role: u.role, studentId: u.student_id, name: u.full_name };
  try { sessionStorage.setItem(AUTH_KEY, String(u.user_id)); } catch (e) {}
  $("loginScreen").hidden = true;
  $("app").hidden = false;
  $("loading").style.display = "none";
  $("userInfo").textContent = `${u.full_name} • ${u.role}`;
  $("menuUser").textContent = `${u.full_name} (${u.role})`;
  document.querySelectorAll(".tab").forEach((b) => (b.hidden = !b.dataset.roles.split(",").includes(u.role)));
  document.querySelectorAll(".admin-only").forEach((el) => (el.hidden = u.role !== "admin"));
  $("attDate").value = todayStr();
  closeMenu();
  resetStudentForm();
  resetSubjectForm();
  markFormKey = ""; bulkKey = "";
  resetViews();
  openPage(page || (u.role === "student" ? "myprofile" : "dashboard"));
}
function logout() {
  session = null;
  try { sessionStorage.removeItem(AUTH_KEY); } catch (e) {}
  $("reportModal").hidden = true;
  $("pwModal").hidden = true;
  closeMenu();
  $("app").hidden = true;
  $("loginScreen").hidden = false;
  $("lPass").value = "";
  $("loginErr").textContent = "";
}
$("loginForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!db) return;
  const uname = $("lUser").value.trim().toLowerCase();
  const u = all("SELECT * FROM users WHERE username=?", [uname])[0];
  $("loginErr").className = "";
  if (u && u.password_hash === hashPw(u.username, $("lPass").value)) {
    $("loginErr").textContent = "";
    $("lPass").value = "";
    startSession(u);
  } else if (!u && all("SELECT 1 FROM signup_requests WHERE username=? AND password_hash=?", [uname, hashPw(uname, $("lPass").value)]).length) {
    $("loginErr").textContent = "Aapki signup request abhi pending hai. Admin approve karega tab login kar sakoge.";
  } else {
    $("loginErr").textContent = "Wrong username or password";
  }
});

// ---------- signup (student / teacher) -> user is added only after the admin approves ----------
function suMsg(text, ok) {
  const m = $("suMsg");
  m.textContent = text;
  m.style.color = text ? (ok ? "#15803d" : "#dc2626") : "";
}
function applySuRole() {
  const st = $("suRole").value === "student";
  $("suStudentFields").hidden = !st;
  $("suTeacherFields").hidden = st;
  $("suRoll").required = st;
  $("suCourse").required = st;
  $("suUser").required = !st;
}
$("suRole").addEventListener("change", applySuRole);
$("signupBtn").addEventListener("click", () => {
  if (!db) return;
  $("signupForm").reset();
  $("suCourse").innerHTML = '<option value="">Select Course</option>' +
    all("SELECT course_id, course_name FROM courses ORDER BY course_name")
      .map((c) => `<option value="${c.course_id}">${esc(c.course_name)}</option>`).join("");
  applySuRole();
  suMsg("");
  $("signupModal").hidden = false;
  $("suName").focus();
});
$("suCancel").addEventListener("click", () => ($("signupModal").hidden = true));
$("signupModal").addEventListener("click", (e) => { if (e.target.id === "signupModal") $("signupModal").hidden = true; });
$("signupForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!db) return;
  const role = $("suRole").value;
  const full = $("suName").value.trim().replace(/\s+/g, " ");
  const pw = $("suPass").value;
  let uname, roll = null, course = null;
  if (full.length < 3) return suMsg("Apna poora naam likho");
  if (role === "student") {
    roll = $("suRoll").value.trim().toUpperCase();
    course = Number($("suCourse").value) || null;
    uname = roll.toLowerCase();
    if (!/^[a-z0-9._-]{3,20}$/.test(uname)) return suMsg("Roll no: 3-20 letters/numbers (a-z, 0-9, . _ -)");
    if (!course) return suMsg("Course select karo");
    const ph = $("suPhone").value.trim();
    if (ph && !/^\d{10}$/.test(ph)) return suMsg("Phone 10 digit ka hona chahiye");
    const ex = all("SELECT student_id FROM students WHERE roll_no = ? COLLATE NOCASE", [roll])[0];
    if (ex && all("SELECT 1 FROM users WHERE student_id=?", [ex.student_id]).length)
      return suMsg("Is roll no ka login pehle se bana hua hai. Login karo ya admin se password reset karwao.");
  } else {
    uname = $("suUser").value.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,20}$/.test(uname)) return suMsg("Username: 3-20 chars (a-z, 0-9, . _ -)");
  }
  if (pw.length < 6) return suMsg("Password kam se kam 6 characters ka rakho");
  if (pw !== $("suPass2").value) return suMsg("Dono password same nahi hain");
  if (all("SELECT 1 FROM users WHERE username=?", [uname]).length) return suMsg("Ye username pehle se maujood hai");
  if (all("SELECT 1 FROM signup_requests WHERE username=? OR roll_no = ? COLLATE NOCASE", [uname, roll || ""]).length)
    return suMsg("Is username / roll no ki request pehle se pending hai");
  try {
    run(`INSERT INTO signup_requests (role, full_name, username, password_hash, roll_no, course_id, email, phone, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [role, full, uname, hashPw(uname, pw), roll, course,
         role === "student" ? ($("suEmail").value.trim() || null) : null,
         role === "student" ? ($("suPhone").value.trim() || null) : null,
         new Date().toISOString().slice(0, 16).replace("T", " ")]);
    $("signupModal").hidden = true;
    $("lUser").value = uname;
    $("loginErr").className = "ok";
    $("loginErr").textContent = "Request bhej di gayi ✔ Admin approve karega tab login kar sakoge.";
    toast("Signup request sent ✔");
  } catch (err) { suMsg("Error: " + err.message); }
});

(async function boot() {
  try {
    await initDb();
    $("loginBtn").disabled = false;
    $("loginBtn").textContent = "Login";
    $("signupBtn").disabled = false;
    let uid = null;
    try { uid = sessionStorage.getItem(AUTH_KEY); } catch (e) {}
    if (uid) {
      const u = all("SELECT * FROM users WHERE user_id=?", [Number(uid)])[0];
      if (u) startSession(u);
    }
  } catch (e) {
    $("loginBtn").textContent = "Database failed to load";
    $("loginErr").textContent = e.message;
  }
})();
