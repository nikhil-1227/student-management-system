-- ============================================================
-- Prabhat Engineering College : Student Management System
-- Database: SQLite     Roles: admin, teacher, student
-- ============================================================
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS courses (
  course_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  course_name    TEXT NOT NULL UNIQUE,
  duration_years INTEGER NOT NULL CHECK (duration_years BETWEEN 1 AND 6)
);

CREATE TABLE IF NOT EXISTS students (
  student_id INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  roll_no    TEXT NOT NULL UNIQUE,
  email      TEXT,
  phone      TEXT,
  course_id  INTEGER NOT NULL,
  photo      TEXT,                       -- small JPEG as base64 data URL
  FOREIGN KEY (course_id) REFERENCES courses(course_id)
);

-- Semester-wise subjects of every course (added by admin)
CREATE TABLE IF NOT EXISTS subjects (
  subject_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id    INTEGER NOT NULL,
  semester     INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 12),  -- app allows 1..(duration_years x 2)
  subject_name TEXT NOT NULL,
  subject_code TEXT NOT NULL,
  teacher_name TEXT,                      -- fallback text only
  teacher_id   INTEGER,                   -- the teacher account that owns the subject
  UNIQUE (course_id, subject_code),
  UNIQUE (course_id, subject_name COLLATE NOCASE),
  FOREIGN KEY (course_id) REFERENCES courses(course_id),
  FOREIGN KEY (teacher_id) REFERENCES users(user_id) ON DELETE SET NULL
);

-- One row per student per subject (no duplicates possible)
CREATE TABLE IF NOT EXISTS marks (
  mark_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  subject_id INTEGER NOT NULL,
  marks      INTEGER NOT NULL CHECK (marks BETWEEN 0 AND 100),
  UNIQUE (student_id, subject_id),
  FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE,
  FOREIGN KEY (subject_id) REFERENCES subjects(subject_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS attendance (
  att_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  att_date   TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('Present','Absent')),
  UNIQUE (student_id, att_date),
  FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS users (
  user_id       INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,            -- SHA-256, never plain text
  role          TEXT NOT NULL CHECK (role IN ('admin','teacher','student')),
  student_id    INTEGER,                  -- set only for role = 'student'
  full_name     TEXT NOT NULL,
  FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE
);

-- Signup requests: a student / teacher asks for an account, the admin approves or rejects it
CREATE TABLE IF NOT EXISTS signup_requests (
  request_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  role          TEXT NOT NULL CHECK (role IN ('teacher','student')),
  full_name     TEXT NOT NULL,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  roll_no       TEXT UNIQUE,
  course_id     INTEGER,
  email         TEXT,
  phone         TEXT,
  created_at    TEXT,
  FOREIGN KEY (course_id) REFERENCES courses(course_id) ON DELETE SET NULL
);

-- ---------------- Sample data ----------------
INSERT INTO courses (course_name, duration_years) VALUES
  ('B.Tech CSE', 4), ('B.Tech ECE', 4), ('BCA', 3);

INSERT INTO students (name, roll_no, email, phone, course_id) VALUES
  ('Rahul Verma',  'CSE001', 'rahul@mail.com',  '9876500001', 1),
  ('Priya Singh',  'CSE002', 'priya@mail.com',  '9876500002', 1),
  ('Amit Kumar',   'ECE001', 'amit@mail.com',   '9876500003', 2),
  ('Sneha Gupta',  'BCA001', 'sneha@mail.com',  '9876500004', 3);

INSERT INTO subjects (course_id, semester, subject_name, subject_code) VALUES
  (1, 3, 'Database Management System', 'CS301'),
  (1, 3, 'Web Technology',             'CS302'),
  (1, 3, 'Operating System',           'CS303'),
  (1, 4, 'Computer Networks',          'CS401'),
  (2, 3, 'Database Management System', 'EC301'),
  (2, 3, 'Web Technology',             'EC302'),
  (3, 3, 'Database Management System', 'BC301'),
  (3, 3, 'Web Technology',             'BC302');

INSERT INTO marks (student_id, subject_id, marks) VALUES
  (1, 1, 82), (1, 2, 91), (1, 3, 76),
  (2, 1, 88), (2, 2, 79), (2, 3, 85),
  (3, 5, 65), (3, 6, 70),
  (4, 7, 90), (4, 8, 94);

INSERT INTO attendance (student_id, att_date, status) VALUES
  (1,'2026-12-10','Present'),(2,'2026-12-10','Present'),(3,'2026-12-10','Absent'),(4,'2026-12-10','Present'),
  (1,'2026-12-11','Present'),(2,'2026-12-11','Absent'),(3,'2026-12-11','Present'),(4,'2026-12-11','Present');

-- Users are created by the app on first run (passwords are hashed in JavaScript):
--   admin / admin123, teacher / teacher123, teacher2 / teacher123, and one login per student (roll no lowercase / student123)
--   Subjects CS301, CS401, EC301, BC301 -> teacher ; CS302, CS303, EC302, BC302 -> teacher2 (subjects.teacher_id)

-- ---------------- Useful queries (viva) ----------------
-- 1. Students with course (JOIN)
-- SELECT s.name, c.course_name FROM students s JOIN courses c ON s.course_id = c.course_id;
-- 2. Semester-wise marks of a student (3-table JOIN)
-- SELECT sb.semester, sb.subject_code, sb.subject_name, sb.teacher_name, m.marks
--   FROM marks m JOIN subjects sb ON sb.subject_id = m.subject_id WHERE m.student_id = 1 ORDER BY sb.semester;
-- 3. Average marks per student (GROUP BY + AVG)
-- SELECT s.name, ROUND(AVG(m.marks),1) AS avg_marks FROM students s JOIN marks m ON s.student_id = m.student_id GROUP BY s.student_id ORDER BY avg_marks DESC;
-- 4. Attendance percentage
-- SELECT s.name, ROUND(100.0*SUM(a.status='Present')/COUNT(*),1) AS att_percent FROM students s JOIN attendance a ON s.student_id=a.student_id GROUP BY s.student_id;
-- 5. Students scoring above average (subquery)
-- SELECT name FROM students WHERE student_id IN (SELECT student_id FROM marks GROUP BY student_id HAVING AVG(marks) > (SELECT AVG(marks) FROM marks));
-- 6. Update (upsert) marks without duplicates
-- INSERT INTO marks (student_id, subject_id, marks) VALUES (1, 1, 90) ON CONFLICT(student_id, subject_id) DO UPDATE SET marks = excluded.marks;


-- ---------------- v6: fees, timetable and exam schedule ----------------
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
);
-- (the app fills sample fees, timetable slots and exams relative to today's date on first run)

-- 7. Fee balance per fee (subquery + SUM)
-- SELECT s.name, f.title, f.amount, COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.fee_id = f.fee_id),0) AS paid
--   FROM fees f JOIN students s ON s.student_id = f.student_id;
-- 8. Weekly timetable of a course and semester
-- SELECT t.day, t.start_time, t.end_time, sb.subject_name, t.room FROM timetable t
--   JOIN subjects sb ON sb.subject_id = t.subject_id WHERE sb.course_id = 1 AND sb.semester = 3 ORDER BY t.day, t.start_time;
-- 9. Upcoming exams
-- SELECT x.exam_date, x.exam_type, sb.subject_name FROM exams x JOIN subjects sb ON sb.subject_id = x.subject_id
--   WHERE x.exam_date >= date('now') ORDER BY x.exam_date;
