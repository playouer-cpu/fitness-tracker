---
name: kiln-fitness-tracker
description: Complete architecture, design system (KILN Minimal Health Tracker), Google Sign-In flow, anti-cheat AI food scanning, Server-First roadmap, and GitHub Pages deployment guide for the KILN Condo Fitness & Nutrition Tracker project. Use when resuming, extending, debugging, or deploying the fitness tracker app or server monitor.
---

# KILN — Condo Fitness & Nutrition Tracker Skill

Use this skill whenever the user wants to resume, modify, extend, or deploy the **KILN Condo Fitness & Nutrition Tracker** (`fitness-tracker`).

## 1. Project Locations & Live URLs

- **Local Workspace Directory**: `/Users/itdevops/Desktop/AU/Antigravity/fitness-tracker/`
- **Original UI Design Reference**: `/Users/itdevops/Desktop/AU/Antigravity/fitness-tracker-design/minimal-health-tracker.html`
- **GitHub Repository**: `https://github.com/playouer-cpu/fitness-tracker`
- **Live Client App (GitHub Pages)**: `https://playouer-cpu.github.io/fitness-tracker/`
- **Live Drive & Storage Console (GitHub Pages)**: `https://playouer-cpu.github.io/fitness-tracker/monitor.html`

---

## 2. Current Status & Architectural Decisions (Updated 2026-12-13)

### Completed & Verified (Pushed on `main` @ `42e3c66`)
1. **Removed All Sample/Mock Accounts & Data**:
   - Eliminated `boss.condo@gmail.com`, `fan.condo@gmail.com`, fake Name/Email login inputs, hardcoded `29 Nov` dates, and fake meal/scan logs across `index.html`, `app.js`, `monitor.html`, `server.py`, and `kiln_db.json`.
   - Login overlay now shows a single **Continue with Google** button (Google Identity Services OAuth 2.0 + `drive.file`).
2. **Interactive Real-Date Week Strip & Per-Day State**:
   - Top week strip (`M`–`S`) supports tapping any date, `‹` / `›` week navigation, `↩ Today` quick jump, and blocks selecting future dates.
   - Switching dates updates **Ledger** (Energy Balance, Macros, Water, Realfit Burn, Chronological Log), **Training** (per-day workout split checklist or Active Recovery checklist + clickable Weekly Schedule), and **Calendar** (real month grid with `<`/`>` navigation).
   - Fixed Realfit card label to display `"Workout Done"` when burn is logged on a rest day, eliminated `-0` display, and fixed bottom-nav overlap on the Chronological Log.
3. **Anti-Cheat AI Food Photo Scanner**:
   - Removed hardcoded 6-dish dropdown presets, portion cheat modifiers, and **Manual Meal** tab so users cannot fake food logs.
   - Supports **0-Baht Free Tier Vision AI** (Google AI Studio `gemini-2.5-flash`, Groq `meta-llama/llama-4-scout-17b-16e-instruct`, or Cloudflare Worker proxy `cloudflare-ai-proxy.js`).
   - Enforces strict JSON verification (`is_food` + `confidence >= 0.5`): non-food photos are rejected in Thai and the commit button stays disabled.
   - Thai error messages for HTTP/502 errors; commit button copy adapts depending on whether Google Drive is connected.

### CRITICAL Architectural Direction for Next Session (User's Principle: Server-First!)
The user explicitly decided **NOT** to put OAuth Client ID setup, API Keys, or backend responsibilities on the client/end-user side:
- **Cost Constraint**: **0 Baht / No paid APIs** (use Free Tier without credit card, Cloudflare free tier, or self-hosted/local AI).
- **Principle**: **Server owns ALL heavy lifting & secrets**; **Client is a thin UI only**:
  - **Client (Frontend)**: Zero `GOOGLE_CLIENT_ID` input boxes, zero Gemini/Groq API Key fields, zero browser-side Drive tokens or `localStorage`-as-database. Users simply open the app → log in → snap a food photo → view their ledger.
  - **Server (Backend)**: Handles real Authentication & Sessions (HttpOnly cookies/JWT), real Database (SQLite/Postgres/D1 — cross-device sync), Server-side AI Vision verification (server analyzes photo AND writes verified meal directly to DB so client cannot spoof calories), and Server-side Photo Storage (disk / R2 / Drive).
- **Current Blocker (Why real users cannot use GitHub Pages yet)**:
  - No 24/7 live Backend Server is deployed yet (`server.py` currently only runs locally on `localhost:8088`, while GitHub Pages is static-only).
  - `GOOGLE_CLIENT_ID` in `config.js` is still empty, and AI Vision has only been tested with mocks (not a real live key yet).

### Immediate Next Step When Resuming
Ask / confirm **where to host the real Server** (all 0-Baht options):
1. **Cloudflare Workers + D1 (SQLite) + R2 (Photos)** — 100% free 24/7 serverless backend (Auth + DB + AI Vision + Photo storage in one place).
2. **Free Cloud PaaS (Render / Fly.io)** — deploy upgraded Python backend (`server.py` → FastAPI + SQLite/Postgres).
3. **Self-Hosted Server / VPS / Local Mac** — Docker/Python + SQLite (+ optional Cloudflare Tunnel) + optional local Vision AI (Ollama).

Once hosting is chosen:
1. Build & deploy the real Server (Auth, DB, AI Vision endpoint, Photo Storage) with secrets stored server-side.
2. Strip all Client ID / API Key setup boxes from `index.html`, `app.js`, and `monitor.html`, pointing the thin frontend directly to the real Server API.
3. End-to-end test real login + real food photo scan + cross-device sync on mobile.

---

## 3. File Structure

1. **`index.html`** — Mobile Client Web App (KILN Minimalist Architectural Ledger UI, desktop iPhone 17 Air / Galaxy S24 Ultra viewport simulator bar, Day/Night/Auto theme, 4 views: `Ledger`, `Training`, `Calendar`, `Profile`, plus Bottom Sheet for AI Photo Scan & Realfit Burn).
2. **`app.js`** — Frontend application logic (currently Google Identity Services OAuth + Drive v3 sync + Free Vision AI client + real local date/week/calendar state; to be simplified into a thin API client once the real Backend Server is deployed).
3. **`config.js`** — Frontend config (`GOOGLE_CLIENT_ID`, `DRIVE_ROOT_FOLDER`, `AI_PROXY_URL`).
4. **`cloudflare-ai-proxy.js`** — Ready-to-deploy free Cloudflare Worker proxy for Gemini 2.5 Flash / Groq Llama 4 Scout Vision (hides API keys server-side).
5. **`monitor.html`** — Drive & Storage Console (cleaned of all mock users and test upload simulators).
6. **`server.py`** — Local Python Backend Server (Port `8088`, clean empty `DEFAULT_STATE`, persists to `kiln_db.json`).
7. **`kiln_db.json`** — Clean empty JSON DB state (zero sample users/logs).
8. **`google-drive-webhook.gs`** — Optional Google Apps Script webhook for Drive folder creation & image upload.

---

## 4. Common Workflows When Resuming

### A. Start Local Python Server
```bash
python3 /Users/itdevops/Desktop/AU/Antigravity/fitness-tracker/server.py
```
- Local Client URL: `http://localhost:8088/index.html`
- Local Monitor URL: `http://localhost:8088/monitor.html`

### B. Deploy Frontend Updates to GitHub Pages
```bash
cd /Users/itdevops/Desktop/AU/Antigravity/fitness-tracker
git add .
git commit -m "Update KILN fitness tracker"
git push origin main
```
*(GitHub CLI `gh` is already authenticated as `playouer-cpu` with `gh auth setup-git` configured.)*
