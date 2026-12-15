-- ============================================================
-- Student Management System : Database Schema + Sample Data
-- Database: SQLite
-- Roles: admin, teacher, student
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

CREATE TABLE IF NOT EXISTS marks (
  mark_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL,
  subject    TEXT NOT NULL,
  marks      INTEGER NOT NULL CHECK (marks BETWEEN 0 AND 100),
  FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE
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

INSERT INTO marks (student_id, subject, marks) VALUES
  (1, 'DBMS', 82), (1, 'Web Tech', 91), (1, 'OS', 76),
  (2, 'DBMS', 88), (2, 'Web Tech', 79), (2, 'OS', 85),
  (3, 'DBMS', 65), (3, 'Web Tech', 70),
  (4, 'DBMS', 90), (4, 'Web Tech', 94);

INSERT INTO attendance (student_id, att_date, status) VALUES
  (1,'2026-12-10','Present'),(2,'2026-12-10','Present'),(3,'2026-12-10','Absent'),(4,'2026-12-10','Present'),
  (1,'2026-12-11','Present'),(2,'2026-12-11','Absent'),(3,'2026-12-11','Present'),(4,'2026-12-11','Present');

-- Users are created by the app on first run (passwords are hashed in JavaScript):
--   admin    / admin123      (role: admin)
--   teacher  / teacher123    (role: teacher)
--   cse001   / student123    (role: student, linked to Rahul Verma)  ... one login per student (roll no lowercase)

-- ---------------- Useful queries (viva) ----------------
-- 1. Students with course (JOIN)
-- SELECT s.name, c.course_name FROM students s JOIN courses c ON s.course_id = c.course_id;
-- 2. Average marks per student (GROUP BY + AVG)
-- SELECT s.name, ROUND(AVG(m.marks),1) AS avg_marks FROM students s JOIN marks m ON s.student_id = m.student_id GROUP BY s.student_id ORDER BY avg_marks DESC;
-- 3. Attendance percentage
-- SELECT s.name, ROUND(100.0*SUM(a.status='Present')/COUNT(*),1) AS att_percent FROM students s JOIN attendance a ON s.student_id=a.student_id GROUP BY s.student_id;
-- 4. Students scoring above average (subquery)
-- SELECT name FROM students WHERE student_id IN (SELECT student_id FROM marks GROUP BY student_id HAVING AVG(marks) > (SELECT AVG(marks) FROM marks));
-- 5. Users and their roles (LEFT JOIN)
-- SELECT u.username, u.role, s.roll_no FROM users u LEFT JOIN students s ON u.student_id = s.student_id;
