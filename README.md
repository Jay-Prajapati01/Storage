<div align="center">

<img src="frontend/public/mediavault-logo.png" alt="MediaVault" width="88" />

# MediaVault

### Your memories. Your GitHub.

**A private, GitHub-native home for your photos and videos — no cloud storage bill, no third-party servers holding your files, no vendor lock-in.**

[![Made with React](https://img.shields.io/badge/Frontend-React_19-61DAFB?style=for-the-badge&logo=react&logoColor=white)](https://react.dev)
[![Made with TypeScript](https://img.shields.io/badge/Language-TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Powered by Express](https://img.shields.io/badge/Backend-Express-000000?style=for-the-badge&logo=express&logoColor=white)](https://expressjs.com/)
[![Storage: GitHub](https://img.shields.io/badge/Storage-GitHub_%2B_Git_LFS-FF6B4A?style=for-the-badge&logo=github&logoColor=white)](https://github.com)
[![Built with Vite](https://img.shields.io/badge/Bundler-Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev)

</div>

---

## 🧩 The problem

Every photo-and-video storage app makes you the same offer: hand us your files, trust our servers, and pay a monthly fee for the privilege. If the company shuts down, changes its pricing, or gets acquired, your memories go with it.

Meanwhile, most people already have a GitHub account — durable, versioned, access-controlled storage they already trust for code — sitting completely unused for anything else.

## 💡 The solution

**MediaVault turns your own GitHub repositories into a private media library**, with a real upload workflow wrapped around them: pick a repo, pick (or create) a folder, drag in your files, and MediaVault handles the rest — including the tricky part most people never think about: **regular Git chokes on large binary files**, so MediaVault automatically routes anything over a configurable size threshold through **Git LFS**, transparently, file by file.

There's no MediaVault database holding your media. There's no MediaVault storage bill. Your files live exactly where you can already see them — in a repository you own, that you can clone, fork, back up, or delete at any time.

---

## ✨ Features

### 🔐 Real GitHub identity, not a MediaVault account
Sign in with GitHub OAuth. MediaVault never sees or stores your password — only a session-scoped access token used to act on your behalf, and only within the repositories you grant access to.

### 📤 Smart, size-aware uploads
- Drag-and-drop or click-to-browse, for images, videos, and `.zip` archives
- Every file is automatically routed to **plain Git** or **Git LFS** based on size, with the thresholds surfaced live in the UI — no silent failures on big video files
- Large batches are automatically split to stay under GitHub's request limits
- Optional custom commit messages per upload

### 🗂️ Real repository & folder browsing
Repositories and folder trees are read live from the GitHub API every time — never a stale local cache. Create a brand-new private repository, or type a new folder path and MediaVault creates it as part of the commit.

### 🧬 Duplicate detection, on your terms
Before anything is written, MediaVault checks the destination folder for name collisions and asks whether to **skip** or **replace** — never a silent overwrite.

### 📊 Analytics that separate media from code
A dedicated Analytics view breaks storage down by **images, videos, and everything else**, per repository, with an activity chart of uploads vs. GitHub commits over time — so "my media storage" is never quietly conflated with source code sitting in the same repo.

### 🕘 A full, permanent activity history
Every upload, skip, duplicate, failure, rejection, and repository creation is recorded as an event — grouped by day, filterable by repository or event type, infinite-scrolling, and live-polled so new activity from another tab or device shows up automatically.

### 👤 Profile, at a glance
Your connected GitHub identity, repository counts, and MediaVault activity totals in one clean view — with quick jumps back into Upload or Analytics.

### 🧩 Chrome extension
Upload from anywhere on the web. The MediaVault side panel works on any page — right-click an image or video to send it straight to your repo, or open the panel to drag in files from your desktop. Shares the same backend and account as the web app.

### 🎨 A workspace that feels considered
Light and dark themes, a distinctive coral-and-teal visual identity, a polished public landing page for signed-out visitors, and thoughtful empty/loading/error states throughout — this isn't a bare-bones API wrapper.

---

## 🏗️ How it works

```
┌────────────────────┐        ┌────────────────────────┐        ┌───────────────────┐
│   React Frontend    │ ─────▶ │   Express API Backend   │ ─────▶ │   GitHub REST API  │
│  (Vite + TypeScript)│  HTTP  │  (session auth, upload   │  HTTPS │   + Git LFS Batch   │
│                      │◀───── │   orchestration, events) │◀────── │        API          │
└────────────────────┘        └────────────────────────┘        └───────────────────┘
                                          │
                                          ▼
                                 ┌──────────────────┐
                                 │  Your GitHub repo  │
                                 │  (the real, only    │
                                 │   copy of your data)│
                                 └──────────────────┘
```

**The key design decision:** MediaVault's backend never becomes a second copy of your media. It's a thin, stateless orchestration layer — the *only* thing it persists locally is a lightweight event log (uploads, skips, failures) used to power History and Analytics. Every byte of your actual photo and video content lives in GitHub, and only GitHub.

### The upload decision tree

```
File selected
     │
     ▼
Size ≤ normal Git threshold? ──Yes──▶ Committed as a normal Git blob
     │No
     ▼
Size ≤ Git LFS max? ──Yes──▶ .gitattributes updated → uploaded via Git LFS batch API → LFS pointer committed
     │No
     ▼
Rejected with a clear reason (no partial or silently-corrupted upload)
```

---

## 🛠️ Tech stack

| Layer | Technology |
|---|---|
| Frontend framework | React 19 + TypeScript |
| Build tooling | Vite 6 |
| Charts | Recharts |
| Icons | lucide-react |
| Backend framework | Express 5 + TypeScript |
| Auth | GitHub OAuth 2.0 (`express-session`) |
| Uploads | `multer` (multipart), streamed to GitHub Contents API / Git LFS Batch API |
| Large file storage | Git LFS (automatic, size-based routing) |
| Persistence | Lightweight JSON event log (no external database required) |

---

## 🚀 Getting started

### 1. Create a GitHub OAuth App
In GitHub → **Settings → Developer settings → OAuth Apps**, create an app with:
- **Homepage URL:** `http://localhost:5173`
- **Authorization callback URL:** `http://localhost:4000/api/auth/github/callback`

### 2. Configure the backend

```bash
cd backend
cp .env.example .env
```

Fill in `.env`:

```dotenv
PORT=4000
FRONTEND_URL=http://localhost:5173
API_URL=http://localhost:4000
GITHUB_CALLBACK_URL=http://localhost:4000/api/auth/github/callback
SESSION_SECRET=replace-with-a-long-random-string
GITHUB_CLIENT_ID=your-oauth-app-client-id
GITHUB_CLIENT_SECRET=your-oauth-app-client-secret
```

### 3. Install and run

```bash
# Backend
cd backend
npm install
npm run dev        # http://localhost:4000

# Frontend (separate terminal)
cd frontend
npm install
npm run dev         # http://localhost:5173
```

Open `http://localhost:5173`, click **Connect GitHub**, and authorize the app.

---

## 📁 Project structure

```
media-vault/
├── backend/
│   ├── src/server.ts        # Express app: auth, uploads, repos, history, analytics
│   └── data/                 # Local event log (JSON) — never your actual media
├── frontend/
│   ├── src/App.tsx           # Upload workspace, queue, modals
│   ├── src/ProfileView.tsx   # GitHub identity + MediaVault activity
│   ├── src/AnalyticsView.tsx # Storage/media breakdown, activity charts
│   ├── src/HistoryView.tsx   # Full event log, filters, infinite scroll
│   └── src/LandingPage.tsx   # Public marketing page for signed-out visitors
└── mediavault-extension/     # Chrome Manifest V3 side panel extension
    ├── src/panel/views/      # Home, Upload, Repos, Queue, History, Analytics, Settings
    ├── src/background/       # Service worker + offscreen document for uploads
    └── src/shared/           # API client, storage, types
```

---

## 🔒 Security & privacy notes

- No password is ever stored — only a session-scoped GitHub OAuth token
- The backend never writes your photos or videos to its own disk beyond a transient upload buffer, cleaned up immediately after each request
- Repository visibility (public/private) is entirely governed by your own GitHub settings — MediaVault defaults new repositories to **private**
- Disconnecting destroys the server session immediately

---

## 🗺️ Roadmap

- [ ] Chrome extension client sharing the same backend and account (upload from anywhere on the web)
- [ ] Configurable per-user storage goals
- [ ] Bulk folder reorganization
- [ ] Shareable read-only album links

---

<div align="center">

**MediaVault** — built around ownership, not lock-in.

</div>
