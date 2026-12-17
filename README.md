# 🎓 Prabhat Engineering College — Student Academic Tracking System
Kanpur Dehat, Uttar Pradesh

A complete role-based project built with **HTML, CSS, JavaScript and SQL (SQLite)**.
SQLite runs inside the browser using [sql.js](https://github.com/sql-js/sql.js) (WebAssembly, bundled in `/lib`), so it needs **no server** and works on GitHub Pages.

## Demo logins
| Role    | Username  | Password     | Can do |
|---------|-----------|--------------|--------|
| Admin   | `admin`   | `admin123`   | Everything: students, photos, courses, **subjects**, marks (single + bulk), attendance, **fees, timetable, exams**, users |
| Teacher | `teacher` / `teacher2` | `teacher123` | View students and reports, mark attendance, add/update marks **only for his own subjects** (single + bulk), view own timetable and exams |
| Student | `cse001`  | `student123` | View own profile, semester-wise marks, grade, rank, attendance; print own report card; view own **fees, receipts, timetable and exams** |

Every student gets a login automatically (username = roll number in lowercase, password `student123`).
Use the **three-line menu (☰)** in the header to **change your password** or **log out**. Forgot a password? Admin can reset it in the **Users** tab.

## Features
- Role-based login (admin / teacher / student), passwords stored as SHA-256 hashes
- Dashboard with stats, bar charts and Top 5 students
- Students: add, edit, delete, photo upload, search, filter, sort, export CSV
- Courses: add / delete (blocked while students or subjects exist)
- **Subjects (admin):** semester-wise subjects per course with subject name, subject code and a **teacher dropdown** (existing teacher accounts). Semesters follow the course duration (2-year course = 4 semesters)
- **Marks:** pick student → subject dropdown (grouped by semester). Existing marks are loaded and *updated*, never duplicated (one row per student per subject)
- **Bulk marks entry (admin and teacher):** choose course + semester + subject, then enter marks of all students at once. A teacher sees only his own subjects
- **Signup:** students and teachers can request an account from the login page (role dropdown). The user is added only after the **admin approves** it in Users → Signup Requests
- **Attendance:** press Present / Absent and it is saved instantly (plus All Present / All Absent)
- **Fees (admin manages, student views own):** add a fee for one student, a whole course or everyone; record full or part payments; status Paid / Partial / Pending / Overdue is calculated automatically; overpayment and duplicate fees are blocked; printable **fee receipt**; CSV export
- **Timetable:** admin builds weekly class slots (course + semester + subject + day + time + room). Clashes of class, teacher or room are blocked. Teacher sees his own classes, student sees his own course and semester
- **Exam schedule:** admin schedules Mid Term / Final / Practical exams (date, time, hall). Duplicate exams and same-class or same-room overlaps are blocked; status shows upcoming / today / completed
- Printable report card (Print → "Save as PDF") with semester-wise tables, college name and address
- User management (admin): add users, reset passwords, approve / reject signups. A student login is always tied to a student record (it shows his own marks and attendance)
- Animated, responsive UI: dark mode (remembers your choice, also on the login page), button animations, swipeable tabs and card-style tables on phones

## Database (see `schema.sql`)
`courses` 1 ── * `subjects` 1 ── * `marks` * ── 1 `students` 1 ── * `attendance`
`subjects` 1 ── * `timetable`, `subjects` 1 ── * `exams`, `students` 1 ── * `fees` 1 ── * `fee_payments`
`students` 1 ── 0..1 `users` (role = student), plus admin and teacher users without a student link.
Uses PRIMARY KEY, FOREIGN KEY, UNIQUE, CHECK constraints, ON DELETE CASCADE and upsert (`ON CONFLICT DO UPDATE`).

## Run locally
    python3 -m http.server 8000
then open http://localhost:8000

## Deploy on GitHub Pages
1. Create a public repo and upload all files of this folder (including the `lib` folder).
2. Settings → Pages → Source: `main` branch, `/ (root)` → Save.
3. Live link: `https://<username>.github.io/<repo-name>/`

**Updating an already deployed site:** repo → Add file → Upload files → drag `index.html`, `style.css`, `script.js`, `schema.sql`, `README.md` (same names replace the old ones) → Commit. Then press Ctrl+Shift+R on the site. Data stored in your browser is kept and upgraded automatically (safety copies are stored under the keys `sms_backup_before_v4` / `sms_backup_before_v5`). The new Fees, Timetable and Exams tables are added empty to an existing database (nothing is changed or deleted); a brand-new database comes with sample data. Subjects whose teacher was typed as plain text stay as they are until the admin selects a real teacher account for them.

## Important notes
- Data is stored in each visitor's own browser (localStorage), so everyone who opens the link gets a private copy of the database.
- Signup requests are stored in the browser where the signup was made, so a request reaches the admin only if it is approved in the **same browser** (fine for a demo on one laptop; a real multi-device signup needs a server-side backend).
- Roles are enforced in the user interface. That is fine for a college demo, but real security needs a server-side backend and a real database.
