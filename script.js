// ================= Student Management System =================
// Database: SQLite running in the browser (sql.js, bundled in /lib).
// The database is saved in the browser's localStorage after every change.
// Roles: admin (everything) • teacher (students view, marks, attendance) • student (own profile only)
//
// NOTE: this is a front-end project. Roles are enforced in the user interface, which is fine for a
// demo / college project, but real security needs a server-side backend.

const STORAGE_KEY = "sms_database_v3";
const AUTH_KEY = "sms_session_uid";
const DEFAULT_STUDENT_PASSWORD = "student123";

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
CREATE TABLE IF NOT EXISTS marks (
  mark_id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  subject TEXT NOT NULL,
  marks INTEGER NOT NULL CHECK (marks BETWEEN 0 AND 100),
  FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE
);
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
);`;

const SEED = `
INSERT INTO courses (course_name, duration_years) VALUES ('B.Tech CSE',4),('B.Tech ECE',4),('BCA',3);
INSERT INTO students (name, roll_no, email, phone, course_id) VALUES
 ('Rahul Verma','CSE001','rahul@mail.com','9876500001',1),
 ('Priya Singh','CSE002','priya@mail.com','9876500002',1),
 ('Amit Kumar','ECE001','amit@mail.com','9876500003',2),
 ('Sneha Gupta','BCA001','sneha@mail.com','9876500004',3);
INSERT INTO marks (student_id, subject, marks) VALUES
 (1,'DBMS',82),(1,'Web Tech',91),(1,'OS',76),
 (2,'DBMS',88),(2,'Web Tech',79),(2,'OS',85),
 (3,'DBMS',65),(3,'Web Tech',70),
 (4,'DBMS',90),(4,'Web Tech',94);
INSERT INTO attendance (student_id, att_date, status) VALUES
 (1,'2026-12-10','Present'),(2,'2026-12-10','Present'),(3,'2026-12-10','Absent'),(4,'2026-12-10','Present'),
 (1,'2026-12-11','Present'),(2,'2026-12-11','Absent'),(3,'2026-12-11','Present'),(4,'2026-12-11','Present');`;

let db, SQL;
let session = null;        // { userId, username, role, studentId, name }
let attState = {};         // student_id -> "Present" | "Absent" (for selected date)
let pendingPhoto;          // undefined = unchanged, "" = removed, string = new data URL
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
function seedUsers() {
  const ins = (u, pw, role, sid, name) =>
    db.run("INSERT INTO users (username, password_hash, role, student_id, full_name) VALUES (?,?,?,?,?)",
           [u, hashPw(u, pw), role, sid, name]);
  ins("admin", "admin123", "admin", null, "Administrator");
  ins("teacher", "teacher123", "teacher", null, "Demo Teacher");
  all("SELECT student_id, name, roll_no FROM students").forEach((s) =>
    ins(s.roll_no.toLowerCase(), DEFAULT_STUDENT_PASSWORD, "student", s.student_id, s.name));
}
function freshDb() {
  db = new SQL.Database();
  db.run("PRAGMA foreign_keys = ON;");
  db.run(SCHEMA);
  db.run(SEED);
  seedUsers();
  save();
}
function isValidDb(d) {
  d.exec("SELECT photo FROM students LIMIT 1; SELECT 1 FROM courses LIMIT 1; SELECT 1 FROM marks LIMIT 1; SELECT 1 FROM attendance LIMIT 1;");
  const admins = d.exec("SELECT COUNT(*) FROM users WHERE role='admin'")[0].values[0][0];
  if (admins < 1) throw new Error("no admin");
}

async function initDb() {
  SQL = await initSqlJs({ locateFile: (f) => "lib/" + f });
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    try {
      db = new SQL.Database(b64ToU8(saved));
      db.run("PRAGMA foreign_keys = ON;");
      isValidDb(db);
    } catch (e) { freshDb(); }
  } else {
    freshDb();
  }
}

// ---------- table / chart builders ----------
function buildTable(el, headers, rows, rowFn) {
  if (!rows.length) { el.innerHTML = "<tr><td>No records found.</td></tr>"; return; }
  el.innerHTML =
    "<thead><tr>" + headers.map((h) => `<th>${esc(h)}</th>`).join("") + "</tr></thead><tbody>" +
    rows.map(rowFn).join("") + "</tbody>";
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
  if (session.role === "student") { renderMyProfile(); renderAccount(); return; }
  renderDashboard();
  renderCourseSelects();
  renderStudents();
  renderMarks();
  renderAttendance();
  renderAccount();
  if (session.role === "admin") { renderCourses(); renderUsers(); }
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
  const cur = $("scourse").value, curF = $("filterCourse").value;
  $("scourse").innerHTML = '<option value="">Select Course</option>' + opts;
  $("filterCourse").innerHTML = '<option value="">All Courses</option>' + opts;
  $("scourse").value = cur;
  $("filterCourse").value = curF;
}

function renderCourses() {
  const rows = all(`SELECT c.course_id, c.course_name, c.duration_years, COUNT(s.student_id) AS total
                    FROM courses c LEFT JOIN students s ON c.course_id = s.course_id
                    GROUP BY c.course_id ORDER BY c.course_name`);
  buildTable($("courseTable"), ["ID", "Course", "Duration (yrs)", "Students", "Action"], rows,
    (r) => `<tr><td>${r.course_id}</td><td>${esc(r.course_name)}</td><td>${r.duration_years}</td><td>${r.total}</td>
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

  const students = all("SELECT student_id, name, roll_no FROM students ORDER BY name");
  const cur = $("mstudent").value;
  $("mstudent").innerHTML = '<option value="">Select Student</option>' +
    students.map((s) => `<option value="${s.student_id}">${esc(s.name)} (${esc(s.roll_no)})</option>`).join("");
  $("mstudent").value = cur;
}

function resultRows() {
  return all(`SELECT s.student_id, s.name, s.roll_no, COUNT(m.mark_id) AS subjects,
                     SUM(m.marks) AS total, ROUND(AVG(m.marks),1) AS avg_marks
              FROM students s JOIN marks m ON s.student_id = m.student_id
              GROUP BY s.student_id ORDER BY avg_marks DESC, s.name`);
}
function renderMarks() {
  buildTable($("resultTable"), ["Name", "Roll No", "Subjects", "Total", "Average", "Grade", "Result"], resultRows(),
    (r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.roll_no)}</td><td>${r.subjects}</td>
      <td>${r.total}</td><td>${r.avg_marks}</td><td>${grade(r.avg_marks)}</td>
      <td class="${r.avg_marks >= 40 ? "pass" : "fail"}">${r.avg_marks >= 40 ? "PASS" : "FAIL"}</td></tr>`);

  buildTable($("markTable"), ["ID", "Student", "Subject", "Marks", "Action"],
    all(`SELECT m.mark_id, s.name, m.subject, m.marks FROM marks m
         JOIN students s ON m.student_id = s.student_id ORDER BY m.mark_id DESC`),
    (r) => `<tr><td>${r.mark_id}</td><td>${esc(r.name)}</td><td>${esc(r.subject)}</td><td>${r.marks}</td>
      <td><button class="btn small" onclick="editMark(${r.mark_id})">Edit</button>
          <button class="btn small red" onclick="deleteMark(${r.mark_id})">Delete</button></td></tr>`);
}

function renderAttendance() {
  const date = $("attDate").value || todayStr();
  const students = all("SELECT student_id, name, roll_no FROM students ORDER BY roll_no");
  const existing = {};
  all("SELECT student_id, status FROM attendance WHERE att_date = ?", [date])
    .forEach((r) => (existing[r.student_id] = r.status));
  attState = {};
  students.forEach((s) => (attState[s.student_id] = existing[s.student_id] || "Present"));
  drawAttTable(students);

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
function drawAttTable(students) {
  if (!students) students = all("SELECT student_id, name, roll_no FROM students ORDER BY roll_no");
  buildTable($("attTable"), ["Roll No", "Name", "Status"], students,
    (s) => {
      const st = attState[s.student_id] || "Present";
      return `<tr><td>${esc(s.roll_no)}</td><td>${esc(s.name)}</td>
        <td><button class="att-toggle ${st === "Present" ? "P" : "A"}" data-id="${s.student_id}">${st}</button></td></tr>`;
    });
}

function renderUsers() {
  const rows = all(`SELECT u.user_id, u.username, u.full_name, u.role, s.roll_no
                    FROM users u LEFT JOIN students s ON u.student_id = s.student_id
                    ORDER BY CASE u.role WHEN 'admin' THEN 1 WHEN 'teacher' THEN 2 ELSE 3 END, u.username`);
  $("userCount").textContent = rows.length;
  buildTable($("userTable"), ["Username", "Name", "Role", "Linked Student", "Action"], rows,
    (r) => `<tr><td>${esc(r.username)}</td><td>${esc(r.full_name)}</td>
      <td><span class="role-tag ${esc(r.role)}">${esc(r.role)}</span></td><td>${esc(r.roll_no || "—")}</td>
      <td><button class="btn small" onclick="resetUserPw(${r.user_id})">Reset Password</button>
          <button class="btn small red" onclick="deleteUser(${r.user_id})">Delete</button></td></tr>`);
  const students = all("SELECT student_id, name, roll_no FROM students ORDER BY roll_no");
  const cur = $("ustudent").value;
  $("ustudent").innerHTML = '<option value="">Link to student...</option>' +
    students.map((s) => `<option value="${s.student_id}">${esc(s.roll_no)} - ${esc(s.name)}</option>`).join("");
  $("ustudent").value = cur;
}

function renderAccount() {
  $("accountInfo").textContent = `Logged in as ${session.username} (${session.role})`;
}

// ---------- student summary / profile / report card ----------
function studentSummary(id) {
  const s = all(`SELECT s.*, c.course_name, c.duration_years FROM students s
                 LEFT JOIN courses c ON s.course_id = c.course_id WHERE s.student_id = ?`, [id])[0];
  if (!s) return null;
  const marks = all("SELECT subject, marks FROM marks WHERE student_id = ? ORDER BY subject", [id]);
  const total = marks.reduce((a, m) => a + m.marks, 0);
  const avg = marks.length ? round1(total / marks.length) : null;
  const att = all(`SELECT COUNT(*) AS days, COALESCE(SUM(status='Present'),0) AS present
                   FROM attendance WHERE student_id = ?`, [id])[0];
  const pct = att.days ? round1((100 * att.present) / att.days) : null;
  const ranked = resultRows();
  const idx = ranked.findIndex((r) => r.student_id === id);
  const history = all("SELECT att_date, status FROM attendance WHERE student_id = ? ORDER BY att_date DESC LIMIT 10", [id]);
  return { s, marks, total, avg, att, pct, rank: idx >= 0 ? idx + 1 : null, ranked: ranked.length, history };
}

function renderMyProfile() {
  const box = $("profileBox");
  const d = session.studentId ? studentSummary(session.studentId) : null;
  if (!d) { box.innerHTML = '<div class="box"><p>No student record is linked to this login.</p></div>'; return; }
  const { s, marks, avg, pct, rank, ranked, att, history } = d;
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
    <div class="grid2">
      <div class="box"><h2>Subject Performance</h2><div class="bars">${barsHTML(marks, "subject", "marks", 100)}</div></div>
      <div class="box"><h2>Marks</h2><div class="scroll"><table>${
        marks.length ? "<thead><tr><th>Subject</th><th>Marks</th><th>Grade</th></tr></thead><tbody>" +
          marks.map((m) => `<tr><td>${esc(m.subject)}</td><td>${m.marks}</td><td>${grade(m.marks)}</td></tr>`).join("") + "</tbody>"
          : "<tr><td>No marks added yet.</td></tr>"}</table></div></div>
    </div>
    <div class="box"><h2>Attendance (${att.present} present of ${att.days} days)</h2><div class="scroll"><table>${
      history.length ? "<thead><tr><th>Date</th><th>Status</th></tr></thead><tbody>" +
        history.map((h) => `<tr><td>${esc(h.att_date)}</td><td class="${h.status === "Present" ? "pass" : "fail"}">${h.status}</td></tr>`).join("") + "</tbody>"
        : "<tr><td>No attendance recorded yet.</td></tr>"}</table></div></div>`;
}

function reportHTML(d) {
  const { s, marks, total, avg, att, pct, rank, ranked } = d;
  const passed = avg !== null && avg >= 40;
  return `
    <div class="rc-head">
      <h1>STUDENT PROGRESS REPORT</h1>
      <p>Prabhat Engineering College • Session 2026-27</p>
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
    <h3>Academic Performance</h3>
    <table>
      <thead><tr><th>#</th><th>Subject</th><th>Marks (/100)</th><th>Grade</th></tr></thead>
      <tbody>${marks.length ? marks.map((m, i) => `<tr><td>${i + 1}</td><td>${esc(m.subject)}</td><td>${m.marks}</td><td>${grade(m.marks)}</td></tr>`).join("")
        : '<tr><td colspan="4">No marks recorded.</td></tr>'}</tbody>
    </table>
    <div class="rc-summary">
      <div><b>${marks.length ? total : "—"}</b><span>Total Marks</span></div>
      <div><b>${avg ?? "—"}</b><span>Average</span></div>
      <div><b>${rank ? rank + " / " + ranked : "—"}</b><span>Class Rank</span></div>
      <div><b>${pct === null ? "—" : pct + "%"}</b><span>Attendance (${att.present}/${att.days})</span></div>
    </div>
    ${avg === null ? "" : `<div class="rc-result" style="color:${passed ? "#15803d" : "#b91c1c"} !important">Result: ${passed ? "PASS" : "FAIL"} • Grade ${grade(avg)}</div>`}
    <div class="rc-sign"><span>Class Teacher</span><span>Principal</span></div>
    <p class="rc-foot">Generated on ${new Date().toLocaleDateString("en-IN")} • Student Management System</p>`;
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

// ---------- attendance (admin + teacher) ----------
$("attTable").addEventListener("click", (e) => {
  const b = e.target.closest(".att-toggle");
  if (!b || !allow("admin", "teacher")) return;
  const id = b.dataset.id;
  attState[id] = attState[id] === "Present" ? "Absent" : "Present";
  b.textContent = attState[id];
  b.className = "att-toggle " + (attState[id] === "Present" ? "P" : "A");
});
$("attDate").addEventListener("change", renderAttendance);
$("allPresent").addEventListener("click", () => { if (!guard("admin", "teacher")) return; Object.keys(attState).forEach((k) => (attState[k] = "Present")); drawAttTable(); });
$("allAbsent").addEventListener("click", () => { if (!guard("admin", "teacher")) return; Object.keys(attState).forEach((k) => (attState[k] = "Absent")); drawAttTable(); });
$("saveAtt").addEventListener("click", () => {
  if (!guard("admin", "teacher")) return;
  const date = $("attDate").value;
  if (!date) return toast("Select a date first");
  const ids = Object.keys(attState);
  if (!ids.length) return toast("No students to mark");
  try {
    ids.forEach((id) => db.run(
      `INSERT INTO attendance (student_id, att_date, status) VALUES (?,?,?)
       ON CONFLICT(student_id, att_date) DO UPDATE SET status = excluded.status`,
      [Number(id), date, attState[id]]));
    save();
    toast("Attendance saved ✔");
    renderAll();
  } catch (err) { toast("Error: " + err.message); }
});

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
let currentEditPhoto = "";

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

// ---------- marks (admin + teacher): add, update, delete ----------
function resetMarkForm() {
  $("markForm").reset();
  $("mid").value = "";
  $("markTitle").textContent = "Add Marks";
  $("saveMark").textContent = "Add";
}
$("cancelMark").addEventListener("click", resetMarkForm);
$("markForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!guard("admin", "teacher")) return;
  const vals = [Number($("mstudent").value), $("msubject").value.trim(), Number($("mmarks").value)];
  try {
    if ($("mid").value) {
      run("UPDATE marks SET student_id=?, subject=?, marks=? WHERE mark_id=?", [...vals, Number($("mid").value)]);
      toast("Marks updated ✔");
    } else {
      run("INSERT INTO marks (student_id, subject, marks) VALUES (?,?,?)", vals);
      toast("Marks added ✔");
    }
    resetMarkForm();
    renderAll();
  } catch (err) { toast("Error: " + err.message); }
});
function editMark(id) {
  if (!guard("admin", "teacher")) return;
  const m = all("SELECT * FROM marks WHERE mark_id=?", [id])[0];
  if (!m) return;
  $("mid").value = m.mark_id;
  $("mstudent").value = m.student_id;
  $("msubject").value = m.subject;
  $("mmarks").value = m.marks;
  $("markTitle").textContent = "Update Marks";
  $("saveMark").textContent = "Update";
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function deleteMark(id) {
  if (!guard("admin", "teacher")) return;
  run("DELETE FROM marks WHERE mark_id=?", [id]);
  if ($("mid").value == id) resetMarkForm();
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

// ---------- users (admin) ----------
$("urole").addEventListener("change", () => { $("ustudent").hidden = $("urole").value !== "student"; });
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
    if (!sid) return toast("Select the student to link");
    full = full || all("SELECT name FROM students WHERE student_id=?", [sid])[0].name;
  }
  try {
    run("INSERT INTO users (username, password_hash, role, student_id, full_name) VALUES (?,?,?,?,?)",
        [uname, hashPw(uname, pw), role, sid, full]);
    $("userForm").reset();
    $("ustudent").hidden = true;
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
  if (!confirm(`Delete user "${u.username}"?`)) return;
  run("DELETE FROM users WHERE user_id=?", [id]);
  toast("User deleted");
  renderAll();
}

// ---------- account: change own password ----------
$("pwForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!session) return;
  const u = all("SELECT * FROM users WHERE user_id=?", [session.userId])[0];
  if (!u || u.password_hash !== hashPw(u.username, $("pwOld").value)) return toast("Current password is wrong");
  if ($("pwNew").value.length < 6) return toast("New password must be at least 6 characters");
  if ($("pwNew").value !== $("pwNew2").value) return toast("New passwords do not match");
  run("UPDATE users SET password_hash=? WHERE user_id=?", [hashPw(u.username, $("pwNew").value), u.user_id]);
  $("pwForm").reset();
  toast("Password changed ✔");
});

// ---------- SQL console (admin) ----------
$("sqlSamples").addEventListener("change", (e) => {
  if (e.target.value) $("sqlInput").value = e.target.value;
});
$("runSql").addEventListener("click", () => {
  if (!guard("admin")) return;
  const sql = $("sqlInput").value.trim();
  const msg = $("sqlMsg");
  msg.className = "";
  $("sqlResult").innerHTML = "";
  if (!sql) return;
  try {
    const res = db.exec(sql);
    if (res.length) {
      const { columns, values } = res[res.length - 1];
      buildTable($("sqlResult"), columns, values,
        (row) => "<tr>" + row.map((v) => `<td>${esc(typeof v === "string" && v.length > 60 ? v.slice(0, 60) + "…" : v)}</td>`).join("") + "</tr>");
      msg.textContent = `✔ ${values.length} row(s) returned`;
    } else {
      msg.textContent = "✔ Query executed successfully";
    }
    if (!/^\s*(select|pragma|explain)/i.test(sql)) {
      // the logged-in user may have been removed by the query
      if (!all("SELECT 1 FROM users WHERE user_id=? AND role='admin'", [session.userId]).length) {
        save(); logout(); toast("Your admin account no longer exists"); return;
      }
      save(); renderAll();
    }
  } catch (err) {
    msg.className = "err";
    msg.textContent = "✖ " + err.message;
  }
});
$("backupDb").addEventListener("click", () => {
  if (!guard("admin")) return;
  const data = db.export();
  db.run("PRAGMA foreign_keys = ON;");
  download("student_management.sqlite", data, "application/octet-stream");
  toast("Backup downloaded");
});
$("restoreDb").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (!guard("admin")) { e.target.value = ""; return; }
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    const test = new SQL.Database(buf);
    isValidDb(test);
    db = test;
    db.run("PRAGMA foreign_keys = ON;");
    save();
    // keep the session only if the same admin still exists in the restored data
    if (!all("SELECT 1 FROM users WHERE user_id=? AND username=? AND role='admin'", [session.userId, session.username]).length) {
      logout(); toast("Database restored. Please log in again."); return;
    }
    renderAll();
    toast("Database restored ✔");
  } catch (err) { toast("Invalid database file"); }
  e.target.value = "";
});
$("resetDb").addEventListener("click", () => {
  if (!guard("admin")) return;
  if (!confirm("Reset database to sample data? All your changes will be lost.")) return;
  freshDb();
  resetStudentForm();
  resetMarkForm();
  $("sqlResult").innerHTML = "";
  $("sqlMsg").textContent = "";
  // sample data always contains the default admin
  const a = all("SELECT * FROM users WHERE username='admin'")[0];
  startSession(a, "console");
  toast("Database reset (you are now logged in as the default admin)");
});

// ---------- tabs ----------
function openPage(name) {
  const tab = document.querySelector(`.tab[data-page="${name}"]`);
  if (!tab || !session || !tab.dataset.roles.split(",").includes(session.role)) return;
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.page === name));
  document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.id === name));
  renderAll();
}
document.querySelectorAll(".tab").forEach((btn) => btn.addEventListener("click", () => openPage(btn.dataset.page)));

// ---------- theme ----------
function applyTheme(t) { document.body.classList.toggle("dark", t === "dark"); }
try { applyTheme(localStorage.getItem("sms_theme")); } catch (e) {}
$("themeBtn").addEventListener("click", () => {
  const dark = !document.body.classList.contains("dark");
  applyTheme(dark ? "dark" : "light");
  try { localStorage.setItem("sms_theme", dark ? "dark" : "light"); } catch (e) {}
});

// ---------- login / logout ----------
function startSession(u, page) {
  session = { userId: u.user_id, username: u.username, role: u.role, studentId: u.student_id, name: u.full_name };
  try { sessionStorage.setItem(AUTH_KEY, String(u.user_id)); } catch (e) {}
  $("loginScreen").hidden = true;
  $("app").hidden = false;
  $("loading").style.display = "none";
  $("userInfo").textContent = `${u.full_name} • ${u.role}`;
  document.querySelectorAll(".tab").forEach((b) => (b.hidden = !b.dataset.roles.split(",").includes(u.role)));
  document.querySelectorAll(".admin-only").forEach((el) => (el.hidden = u.role !== "admin"));
  $("attDate").value = todayStr();
  resetStudentForm();
  resetMarkForm();
  openPage(page || (u.role === "student" ? "myprofile" : "dashboard"));
}
function logout() {
  session = null;
  try { sessionStorage.removeItem(AUTH_KEY); } catch (e) {}
  $("reportModal").hidden = true;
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
  if (u && u.password_hash === hashPw(u.username, $("lPass").value)) {
    $("loginErr").textContent = "";
    $("lPass").value = "";
    startSession(u);
  } else {
    $("loginErr").textContent = "Wrong username or password";
  }
});
$("logoutBtn").addEventListener("click", logout);
$("reportModal").addEventListener("click", (e) => { if (e.target.id === "reportModal") $("reportModal").hidden = true; });

(async function boot() {
  try {
    await initDb();
    $("loginBtn").disabled = false;
    $("loginBtn").textContent = "Login";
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
