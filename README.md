# The Meridian — News Website

A full-stack news website built with **zero external dependencies** using Node.js (`v22.5+` / `v24` native `node:sqlite`), HTML, CSS, and vanilla JavaScript.

## Features

- **Unrestricted Client / Reader Experience**
  - Readers can browse all published stories, filter by category (`World`, `Technology`, `Business`, `Science`, `Transit`, `Sports`, `Culture`), search headlines, and read full articles **without creating an account or logging in**.
  - Readers can post comments on any article immediately (name defaults to `Guest Reader` if left blank).
- **Separate Access Portal & Admin Login**
  - `/login` provides a clear split portal between **Reader / Client (Unrestricted)** and **Admin Editor Login**.
  - `/admin/login` is a dedicated username & password sign-in page backed by salted `scrypt` password hashing and `HttpOnly; SameSite=Lax` sessions stored in SQLite.
- **Admin Newsroom Studio (`/admin`)**
  - Protected dashboard — unauthenticated visitors are redirected to `/admin/login`, and all mutation API endpoints return `401 Unauthorized` without an active admin session.
  - Publish new stories, edit existing stories, toggle **Lead Featured Story** or **Breaking News**, and delete stories.
  - **Photo Uploads**: Upload PNG, JPEG, WebP, or GIF photos via click or drag-and-drop (up to 10 MB, validated by magic bytes and stored locally in `uploads/`), or paste an external image URL.
  - Moderate and delete reader comments across all articles.
  - Change the admin password from the **Admin Password** tab.

## Quick Start

1. Open a terminal in this folder:
   ```powershell
   cd C:\Users\mothe\.gemini\antigravity\scratch\news-website
   ```
2. Start the server:
   ```powershell
   node server.js
   ```
3. Open in your browser:
   - **Public Reader Site:** http://localhost:3000/
   - **Access Portal (Reader vs Admin):** http://localhost:3000/login
   - **Admin Login:** http://localhost:3000/admin/login
   - **Admin Dashboard:** http://localhost:3000/admin

## Default Admin Credentials

Created automatically on first startup if no admin account exists:

- **Username:** `admin`
- **Password:** `admin123`

> You can override these before first launch using environment variables `ADMIN_USERNAME` and `ADMIN_PASSWORD`, or update the password anytime inside `/admin` → **Admin Password**.

## Project Structure

```text
news-website/
├── server.js          # HTTP server, REST API, multipart image upload, static routing
├── db.js              # SQLite schema, scrypt auth helpers, session store, seed data
├── package.json       # App metadata & start script
├── .env.example       # Sample environment variable config
├── data/news.db       # Auto-created SQLite database
├── uploads/           # Uploaded article photos + bundled editorial sample images
└── public/
    ├── index.html     # Public reader front page
    ├── article.html   # Full article reader & unrestricted comment thread
    ├── login.html     # Split Client vs Admin access portal
    ├── admin-login.html # Dedicated admin username/password login
    ├── admin.html     # Admin Newsroom Studio dashboard
    ├── styles.css     # Editorial broadsheet styling
    └── js/            # Frontend API & page controllers
```
