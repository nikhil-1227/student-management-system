# 🎓 Student Management System

A complete role-based project built with **HTML, CSS, JavaScript and SQL (SQLite)**.
SQLite runs inside the browser using [sql.js](https://github.com/sql-js/sql.js) (WebAssembly, bundled in `/lib`), so it needs **no server** and works on GitHub Pages.

## Demo logins
| Role    | Username  | Password     | Can do |
|---------|-----------|--------------|--------|
| Admin   | `admin`   | `admin123`   | Everything: students, photos, courses, marks, attendance, users, SQL console, backup |
| Teacher | `teacher` | `teacher123` | View students and reports, add/update/delete marks, mark attendance |
| Student | `cse001`  | `student123` | View own profile, marks, grade, rank, attendance; print own report card |

Every student gets a login automatically (username = roll number in lowercase, password `student123`). Everyone can change their own password in the **Account** tab. Admin can create users and reset passwords in the **Users** tab.

## Features
- Role-based login (admin / teacher / student), passwords stored as SHA-256 hashes
- Dashboard with stats, bar charts and Top 5 students
- Students: add, edit, delete, **photo upload** (auto-resized to 200x200), search, filter, sort, export CSV
- **Printable report card** (Print → "Save as PDF"): photo, marks, grade, total, average, class rank, attendance, result
- Courses: add / delete (blocked when students are enrolled)
- Marks: add, **update**, delete, automatic grade and PASS/FAIL, export CSV
- Attendance: date-wise marking, attendance % report
- User management (admin)
- SQL Console with sample queries (JOIN, GROUP BY, subquery), backup / restore (.sqlite), reset
- Dark mode, responsive (mobile friendly)

## Database (see `schema.sql`)
`courses` 1 ── * `students` 1 ── * `marks`
`students` 1 ── * `attendance`
`students` 1 ── 0..1 `users` (role = student), plus admin and teacher users without a student link.
Uses PRIMARY KEY, FOREIGN KEY, UNIQUE, CHECK constraints and ON DELETE CASCADE.

## Run locally
Use any static server, e.g.

    python3 -m http.server 8000

then visit http://localhost:8000
(Opening the file directly with double-click may block the WebAssembly file in some browsers.)

## Deploy on GitHub Pages
1. Create a new public repo and upload all files of this folder (including the `lib` folder and `.nojekyll`).
2. Settings → Pages → Source: `main` branch, `/ (root)` → Save.
3. Your live link: `https://<username>.github.io/<repo-name>/`

## Important notes
- Data is stored in each visitor's own browser (localStorage), so every person who opens the link gets their own private copy of the database. Users created on one device do not appear on another.
- Roles are enforced in the user interface. This is right for a college demo, but real security needs a server-side backend and real database.
