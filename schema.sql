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
  semester     INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 8),
  subject_name TEXT NOT NULL,
  subject_code TEXT NOT NULL,
  teacher_name TEXT,
  UNIQUE (course_id, subject_code),
  UNIQUE (course_id, subject_name COLLATE NOCASE),
  FOREIGN KEY (course_id) REFERENCES courses(course_id)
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

-- ---------------- Sample data ----------------
INSERT INTO courses (course_name, duration_years) VALUES
  ('B.Tech CSE', 4), ('B.Tech ECE', 4), ('BCA', 3);

INSERT INTO students (name, roll_no, email, phone, course_id) VALUES
  ('Rahul Verma',  'CSE001', 'rahul@mail.com',  '9876500001', 1),
  ('Priya Singh',  'CSE002', 'priya@mail.com',  '9876500002', 1),
  ('Amit Kumar',   'ECE001', 'amit@mail.com',   '9876500003', 2),
  ('Sneha Gupta',  'BCA001', 'sneha@mail.com',  '9876500004', 3);

INSERT INTO subjects (course_id, semester, subject_name, subject_code, teacher_name) VALUES
  (1, 3, 'Database Management System', 'CS301', 'Dr. R. K. Sharma'),
  (1, 3, 'Web Technology',             'CS302', 'Prof. A. Mishra'),
  (1, 3, 'Operating System',           'CS303', 'Prof. S. Tiwari'),
  (1, 4, 'Computer Networks',          'CS401', 'Dr. P. Yadav'),
  (2, 3, 'Database Management System', 'EC301', 'Prof. N. Verma'),
  (2, 3, 'Web Technology',             'EC302', 'Prof. K. Singh'),
  (3, 3, 'Database Management System', 'BC301', 'Prof. M. Gupta'),
  (3, 3, 'Web Technology',             'BC302', 'Prof. D. Pandey');

INSERT INTO marks (student_id, subject_id, marks) VALUES
  (1, 1, 82), (1, 2, 91), (1, 3, 76),
  (2, 1, 88), (2, 2, 79), (2, 3, 85),
  (3, 5, 65), (3, 6, 70),
  (4, 7, 90), (4, 8, 94);

INSERT INTO attendance (student_id, att_date, status) VALUES
  (1,'2026-12-10','Present'),(2,'2026-12-10','Present'),(3,'2026-12-10','Absent'),(4,'2026-12-10','Present'),
  (1,'2026-12-11','Present'),(2,'2026-12-11','Absent'),(3,'2026-12-11','Present'),(4,'2026-12-11','Present');

-- Users are created by the app on first run (passwords are hashed in JavaScript):
--   admin / admin123, teacher / teacher123, and one login per student (roll no lowercase / student123)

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
