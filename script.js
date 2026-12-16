// ================= Prabhat Engineering College : Student Management System =================
// Database: SQLite running in the browser (sql.js, bundled in /lib).
// The database is saved in the browser's localStorage after every change.
// Roles: admin (everything) • teacher (students view, marks, attendance) • student (own profile only)
//
// NOTE: this is a front-end project. Roles are enforced in the user interface, which is fine for a
// demo / college project, but real security needs a server-side backend.

const STORAGE_KEY = "sms_database_v3";          // same key as before: existing data is kept and migrated
const BACKUP_KEY = "sms_backup_before_v4";      // copy of the old database, saved once before migration
const AUTH_KEY = "sms_session_uid";
const DB_VERSION = 4;
const DEFAULT_STUDENT_PASSWORD = "student123";
const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];

const SUBJECTS_SQL = `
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
);`;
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
${SUBJECTS_SQL}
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
);`;

const SEED = `
INSERT INTO courses (course_name, duration_years) VALUES ('B.Tech CSE',4),('B.Tech ECE',4),('BCA',3);
INSERT INTO students (name, roll_no, email, phone, course_id) VALUES
 ('Rahul Verma','CSE001','rahul@mail.com','9876500001',1),
 ('Priya Singh','CSE002','priya@mail.com','9876500002',1),
 ('Amit Kumar','ECE001','amit@mail.com','9876500003',2),
 ('Sneha Gupta','BCA001','sneha@mail.com','9876500004',3);
INSERT INTO subjects (course_id, semester, subject_name, subject_code, teacher_name) VALUES
 (1,3,'Database Management System','CS301','Dr. R. K. Sharma'),
 (1,3,'Web Technology','CS302','Prof. A. Mishra'),
 (1,3,'Operating System','CS303','Prof. S. Tiwari'),
 (1,4,'Computer Networks','CS401','Dr. P. Yadav'),
 (2,3,'Database Management System','EC301','Prof. N. Verma'),
 (2,3,'Web Technology','EC302','Prof. K. Singh'),
 (3,3,'Database Management System','BC301','Prof. M. Gupta'),
 (3,3,'Web Technology','BC302','Prof. D. Pandey');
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
function semOptions(firstLabel) {
  return (firstLabel ? `<option value="">${firstLabel}</option>` : "") +
    SEMESTERS.map((s) => `<option value="${s}">Semester ${s}</option>`).join("");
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
  all("SELECT student_id, name, roll_no FROM students").forEach((s) =>
    ins(s.roll_no.toLowerCase(), DEFAULT_STUDENT_PASSWORD, "student", s.student_id, s.name));
}
function freshDb() {
  db = new SQL.Database();
  db.run("PRAGMA foreign_keys = ON;");
  db.run(SCHEMA);
  db.run(SEED);
  seedUsers();
  db.run("PRAGMA user_version = " + DB_VERSION);
  save();
}

// Old databases kept the subject as free text inside `marks`. Move it to the new `subjects` table,
// remove duplicate (student, subject) rows (the newest one wins) and keep everything else untouched.
function migrate() {
  const cols = all("PRAGMA table_info(marks)").map((c) => c.name);
  if (cols.includes("subject_id")) return false;
  transaction(() => {
    db.run(SUBJECTS_SQL);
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
    db.run("PRAGMA user_version = " + DB_VERSION);
  });
  return true;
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
  const cols = all("PRAGMA table_info(marks)").map((c) => c.name);
  if (!cols.includes("subject_id")) {
    try { localStorage.setItem(BACKUP_KEY, saved); } catch (_) {}   // safety copy of the old data
    migrate();
  }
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
  if (session.role === "student") { renderMyProfile(); return; }
  renderDashboard();
  renderCourseSelects();
  renderStudents();
  renderMarks();
  renderAttendance();
  if (session.role === "admin") { renderCourses(); renderSubjects(); renderUsers(); }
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
  setSelect($("bulkCourse"), '<option value="">Select Course</option>' + opts);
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

  const students = all("SELECT student_id, name, roll_no FROM students ORDER BY name");
  const opts = students.map((s) => `<option value="${s.student_id}">${esc(s.name)} (${esc(s.roll_no)})</option>`).join("");
  setSelect($("mstudent"), '<option value="">Select Student</option>' + opts);
  setSelect($("markFilterStudent"), '<option value="">All Students</option>' + opts);
}

// ---------- subjects (admin) ----------
function renderSubjects() {
  setSelect($("subSem"), semOptions("Select Semester"));
  setSelect($("subFilterSem"), semOptions("All Semesters"));
  const cid = $("subFilterCourse").value, sem = $("subFilterSem").value;
  let sql = `SELECT sb.*, c.course_name,
                    (SELECT COUNT(*) FROM marks m WHERE m.subject_id = sb.subject_id) AS n_marks
             FROM subjects sb JOIN courses c ON c.course_id = sb.course_id WHERE 1=1`;
  const params = [];
  if (cid) { sql += " AND sb.course_id = ?"; params.push(Number(cid)); }
  if (sem) { sql += " AND sb.semester = ?"; params.push(Number(sem)); }
  sql += " ORDER BY c.course_name, sb.semester, sb.subject_name";
  const rows = all(sql, params);
  $("subjectCount").textContent = rows.length;
  buildTable($("subjectTable"), ["Course", "Sem", "Code", "Subject", "Teacher", "Marks entered", "Action"], rows,
    (r) => `<tr><td>${esc(r.course_name)}</td><td>${r.semester}</td><td>${esc(r.subject_code)}</td>
      <td>${esc(r.subject_name)}</td><td>${esc(r.teacher_name)}</td><td>${r.n_marks}</td>
      <td><button class="btn small" onclick="editSubject(${r.subject_id})">Edit</button>
          <button class="btn small red" onclick="deleteSubject(${r.subject_id})">Delete</button></td></tr>`);
}
function resetSubjectForm() {
  $("subjectForm").reset();
  $("subid").value = "";
  $("subjectTitle").textContent = "Add Subject";
  $("saveSubject").textContent = "Add Subject";
  $("cancelSubject").hidden = true;
}
$("cancelSubject").addEventListener("click", resetSubjectForm);
$("subFilterCourse").addEventListener("change", renderSubjects);
$("subFilterSem").addEventListener("change", renderSubjects);
$("subjectForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!guard("admin")) return;
  const id = $("subid").value;
  const course = Number($("subCourse").value), sem = Number($("subSem").value);
  const name = $("subName").value.trim().replace(/\s+/g, " ");
  const code = $("subCode").value.trim().toUpperCase();
  const teacher = $("subTeacher").value.trim();
  if (!course) return toast("Select a course");
  if (!SEMESTERS.includes(sem)) return toast("Select a semester");
  if (name.length < 2) return toast("Enter the subject name");
  if (!/^[A-Z0-9._-]{2,12}$/.test(code)) return toast("Subject code: 2-12 letters/numbers (e.g. CS301)");
  if (!teacher) return toast("Enter the teacher name");
  try {
    if (id) {
      const cur = all("SELECT course_id FROM subjects WHERE subject_id=?", [Number(id)])[0];
      const n = all("SELECT COUNT(*) AS n FROM marks WHERE subject_id=?", [Number(id)])[0].n;
      if (cur && cur.course_id !== course && n > 0) return toast("Course cannot be changed: marks are already entered for this subject");
      run("UPDATE subjects SET course_id=?, semester=?, subject_name=?, subject_code=?, teacher_name=? WHERE subject_id=?",
          [course, sem, name, code, teacher, Number(id)]);
      toast("Subject updated ✔");
    } else {
      run("INSERT INTO subjects (course_id, semester, subject_name, subject_code, teacher_name) VALUES (?,?,?,?,?)",
          [course, sem, name, code, teacher]);
      toast("Subject added ✔");
    }
    resetSubjectForm();
    bulkKey = "";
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
  $("subSem").value = s.semester;
  $("subName").value = s.subject_name;
  $("subCode").value = s.subject_code;
  $("subTeacher").value = s.teacher_name || "";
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
function resultRows() {
  return all(`SELECT s.student_id, s.name, s.roll_no, COUNT(m.mark_id) AS subjects,
                     SUM(m.marks) AS total, ROUND(AVG(m.marks),1) AS avg_marks
              FROM students s JOIN marks m ON s.student_id = m.student_id
              GROUP BY s.student_id ORDER BY avg_marks DESC, s.name`);
}
function renderMarks() {
  fillMarkSubjects();
  setSelect($("markFilterSem"), semOptions("All Semesters"));

  buildTable($("resultTable"), ["Name", "Roll No", "Subjects", "Total", "Average", "Grade", "Result"], resultRows(),
    (r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.roll_no)}</td><td>${r.subjects}</td>
      <td>${r.total}</td><td>${r.avg_marks}</td><td>${grade(r.avg_marks)}</td>
      <td class="${r.avg_marks >= 40 ? "pass" : "fail"}">${r.avg_marks >= 40 ? "PASS" : "FAIL"}</td></tr>`);

  const fs = $("markFilterStudent").value, fm = $("markFilterSem").value;
  let sql = `SELECT m.mark_id, s.name, s.roll_no, sb.semester, sb.subject_code, sb.subject_name, sb.teacher_name, m.marks
             FROM marks m JOIN students s ON m.student_id = s.student_id
             JOIN subjects sb ON sb.subject_id = m.subject_id WHERE 1=1`;
  const params = [];
  if (fs) { sql += " AND m.student_id = ?"; params.push(Number(fs)); }
  if (fm) { sql += " AND sb.semester = ?"; params.push(Number(fm)); }
  sql += " ORDER BY s.name, sb.semester, sb.subject_name";
  const rows = all(sql, params);
  $("markCount").textContent = rows.length;
  buildTable($("markTable"), ["Student", "Roll No", "Sem", "Code", "Subject", "Teacher", "Marks", "Action"], rows,
    (r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.roll_no)}</td><td>${r.semester}</td><td>${esc(r.subject_code)}</td>
      <td>${esc(r.subject_name)}</td><td>${esc(r.teacher_name)}</td><td>${r.marks}</td>
      <td><button class="btn small" onclick="editMark(${r.mark_id})">Edit</button>
          <button class="btn small red" onclick="deleteMark(${r.mark_id})">Delete</button></td></tr>`);
  if (allow("admin")) renderBulk();
}
$("markFilterStudent").addEventListener("change", renderMarks);
$("markFilterSem").addEventListener("change", renderMarks);

// subject dropdown depends on the chosen student (his course, grouped by semester)
function fillMarkSubjects() {
  const sel = $("msubject");
  const sid = Number($("mstudent").value);
  if (!sid) {
    sel.innerHTML = '<option value="">Select student first</option>';
    sel.disabled = true;
    markFormKey = "";
    $("markHint").textContent = "";
    return;
  }
  const subs = all(`SELECT * FROM subjects
                    WHERE course_id = (SELECT course_id FROM students WHERE student_id = ?)
                       OR subject_id IN (SELECT subject_id FROM marks WHERE student_id = ?)
                    ORDER BY semester, subject_name`, [sid, sid]);
  const cur = sel.value;
  if (!subs.length) {
    sel.innerHTML = '<option value="">No subjects for this course (admin must add)</option>';
    sel.disabled = true;
    markFormKey = "";
    $("markHint").textContent = "";
    return;
  }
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

// ---------- bulk marks entry (admin) ----------
function renderBulk() {
  setSelect($("bulkSem"), semOptions("Select Semester"));
  const course = $("bulkCourse").value, sem = $("bulkSem").value;
  let subs = [];
  if (course && sem) subs = all("SELECT * FROM subjects WHERE course_id=? AND semester=? ORDER BY subject_name", [Number(course), Number(sem)]);
  const cur = $("bulkSubject").value;
  $("bulkSubject").innerHTML = (course && sem
      ? (subs.length ? '<option value="">Select Subject</option>' : '<option value="">No subjects in this semester</option>')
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
  if (!course || !sem || !sub) {
    table.innerHTML = "";
    $("bulkSave").hidden = true;
    $("bulkInfo").textContent = "Course, semester aur subject chuno, phir sab students ke marks ek saath bharo. Khaali chhode gaye marks change nahi hote.";
    return;
  }
  const s = all("SELECT * FROM subjects WHERE subject_id=?", [Number(sub)])[0];
  if (!s) { table.innerHTML = ""; $("bulkSave").hidden = true; return; }
  const students = all(`SELECT st.student_id, st.name, st.roll_no, m.marks
                        FROM students st LEFT JOIN marks m ON m.student_id = st.student_id AND m.subject_id = ?
                        WHERE st.course_id = ? ORDER BY st.roll_no`, [s.subject_id, s.course_id]);
  $("bulkInfo").textContent = `${s.subject_name} (${s.subject_code}) • Semester ${s.semester} • Teacher: ${s.teacher_name || "-"} • ${students.length} student(s)`;
  buildTable(table, ["Roll No", "Name", "Marks (0-100)"], students,
    (r) => `<tr><td>${esc(r.roll_no)}</td><td>${esc(r.name)}</td>
      <td><input class="bulk-input" type="number" min="0" max="100" step="1" data-sid="${r.student_id}" data-roll="${esc(r.roll_no)}" value="${r.marks ?? ""}"></td></tr>`);
  $("bulkSave").hidden = students.length === 0;
}
["bulkCourse", "bulkSem", "bulkSubject"].forEach((id) =>
  $(id).addEventListener("change", () => { if (id !== "bulkSubject") $("bulkSubject").value = ""; renderBulk(); }));
$("bulkSave").addEventListener("click", () => {
  if (!guard("admin")) return;
  const sub = Number($("bulkSubject").value);
  if (!sub) return toast("Select a subject");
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
  setSelect($("ustudent"), '<option value="">Link to student...</option>' +
    students.map((s) => `<option value="${s.student_id}">${esc(s.roll_no)} - ${esc(s.name)}</option>`).join(""));
}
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
  const marks = all(`SELECT m.marks, sb.subject_name, sb.subject_code, sb.teacher_name, sb.semester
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
  if (e.key === "Escape") { closeMenu(); $("pwModal").hidden = true; $("reportModal").hidden = true; }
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
  if (u && u.password_hash === hashPw(u.username, $("lPass").value)) {
    $("loginErr").textContent = "";
    $("lPass").value = "";
    startSession(u);
  } else {
    $("loginErr").textContent = "Wrong username or password";
  }
});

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
