# 🎓 Prabhat Engineering College — Student Management System
Kanpur Dehat, Uttar Pradesh

A complete role-based project built with **HTML, CSS, JavaScript and SQL (SQLite)**.
SQLite runs inside the browser using [sql.js](https://github.com/sql-js/sql.js) (WebAssembly, bundled in `/lib`), so it needs **no server** and works on GitHub Pages.

## Demo logins
| Role    | Username  | Password     | Can do |
|---------|-----------|--------------|--------|
| Admin   | `admin`   | `admin123`   | Everything: students, photos, courses, **subjects**, marks (single + bulk), attendance, users |
| Teacher | `teacher` | `teacher123` | View students and reports, add/update marks, mark attendance |
| Student | `cse001`  | `student123` | View own profile, semester-wise marks, grade, rank, attendance; print own report card |

Every student gets a login automatically (username = roll number in lowercase, password `student123`).
Use the **three-line menu (☰)** in the header to **change your password** or **log out**. Forgot a password? Admin can reset it in the **Users** tab.

## Features
- Role-based login (admin / teacher / student), passwords stored as SHA-256 hashes
- Dashboard with stats, bar charts and Top 5 students
- Students: add, edit, delete, photo upload, search, filter, sort, export CSV
- Courses: add / delete (blocked while students or subjects exist)
- **Subjects (admin):** semester-wise subjects per course with subject name, subject code and teacher name
- **Marks:** pick student → subject dropdown (grouped by semester). Existing marks are loaded and *updated*, never duplicated (one row per student per subject)
- **Bulk marks entry (admin):** choose course + semester + subject, then enter marks of all students at once
- **Attendance:** press Present / Absent and it is saved instantly (plus All Present / All Absent)
- Printable report card (Print → "Save as PDF") with semester-wise tables, college name and address
- User management (admin)
- Animated, responsive UI: dark mode (remembers your choice, also on the login page), button animations, swipeable tabs and card-style tables on phones

## Database (see `schema.sql`)
`courses` 1 ── * `subjects` 1 ── * `marks` * ── 1 `students` 1 ── * `attendance`
`students` 1 ── 0..1 `users` (role = student), plus admin and teacher users without a student link.
Uses PRIMARY KEY, FOREIGN KEY, UNIQUE, CHECK constraints, ON DELETE CASCADE and upsert (`ON CONFLICT DO UPDATE`).

## Run locally
    python3 -m http.server 8000
then open http://localhost:8000

## Deploy on GitHub Pages
1. Create a public repo and upload all files of this folder (including the `lib` folder).
2. Settings → Pages → Source: `main` branch, `/ (root)` → Save.
3. Live link: `https://<username>.github.io/<repo-name>/`

**Updating an already deployed site:** repo → Add file → Upload files → drag `index.html`, `style.css`, `script.js`, `schema.sql`, `README.md` (same names replace the old ones) → Commit. Then press Ctrl+Shift+R on the site. Data stored in your browser is kept and the old marks are converted to the new subject format automatically (a safety copy is stored under the key `sms_backup_before_v4`).

## Important notes
- Data is stored in each visitor's own browser (localStorage), so everyone who opens the link gets a private copy of the database.
- Roles are enforced in the user interface. That is fine for a college demo, but real security needs a server-side backend and a real database.
