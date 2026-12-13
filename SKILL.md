---
name: kiln-fitness-tracker
description: Complete architecture, design system (KILN Minimal Health Tracker), Google Sign-In flow, Google Drive folder hierarchy, Realfit Smart Watch integration, and GitHub Pages deployment guide for the KILN Condo Fitness & Nutrition Tracker project. Use when resuming, extending, debugging, or deploying the fitness tracker app or server monitor.
---

# KILN — Condo Fitness & Nutrition Tracker Skill

Use this skill whenever the user wants to resume, modify, extend, or deploy the **KILN Condo Fitness & Nutrition Tracker** (`fitness-tracker`).

## 1. Project Locations & Live URLs

- **Local Workspace Directory**: `/Users/itdevops/Desktop/AU/antigravity/fitness-tracker/`
- **Original UI Design Reference**: `/Users/itdevops/Desktop/AU/Antigravity/fitness-tracker-design/minimal-health-tracker.html`
- **GitHub Repository**: `https://github.com/playouer-cpu/fitness-tracker`
- **Live Client App (GitHub Pages)**: `https://playouer-cpu.github.io/fitness-tracker/`
- **Live Server & Drive Monitor (GitHub Pages)**: `https://playouer-cpu.github.io/fitness-tracker/monitor.html`

---

## 2. File Structure

1. **`index.html`** — Mobile Client Web App (PWA-ready, KILN Minimalist Architectural Ledger UI):
   - **Desktop Viewport Simulator Bar**: 1:1 pixel scale switcher between **iPhone 17 Air (`393×852 px`, rounded)** and **Samsung Galaxy S24 Ultra (`412×915 px`, boxy corners)**, plus 88%/100% zoom. Automatically hides on real mobile screens (`max-width: 480px`).
   - **Google Sign-In Overlay (`#auth-overlay`)**: Quick account switcher (`boss.condo@gmail.com`, `fan.condo@gmail.com`) and custom Gmail sign-in. Works both against local `server.py` and standalone on GitHub Pages (`localStorage` + `kiln_db.json`).
   - **Top-Right 3-Lines Hamburger Menu (`#hamburger-popover`)**:
     - Displays currently signed-in Gmail user.
     - **Display Mode Switcher**: `Day` (Light Warm Paper `#F7F6F2`), `Night` (Dark Obsidian `#141413`), and `Auto` (Adaptive by time 06:00–17:59 light / 18:00–05:59 dark).
     - Links to Profile, Server Monitor (`monitor.html`), and `Switch Google Account / Sign Out`.
   - **4 Primary Views (Bottom Monoline SVG Navigation + Center `+` FAB)**:
     - **`Ledger`**: Energy Balance card (Remaining / Intake / Realfit Burn / Budget), Protein/Carbs/Fat progress bars, Hydration 8-step pip tracker (`+250ml`), Realfit Smart Watch Heart Rate Zone 2 guide, Server Photo Scan trigger, and Dynamic Chronological Log (with category filters & `×` delete button).
     - **`Training`**: Today's Condo Gym session checklist + Weekly Condo Schedule dynamically generated from the user's selected gym days (`จ.`–`อา.`) and biological sex (`Male` vs `Female`).
     - **`Calendar`**: Monthly calendar grid with nutrition & gym day indicators + direct **Google Calendar (Gmail)** event export.
     - **`Profile`**: Personalized configuration (Name, Signed-in Gmail, Biological Sex `Male`/`Female`, Age, Weight, Height, Custom 7-day Condo Gym Days picker, Target Objective, and BMR/TDEE/Realfit Zone 2 calculator).
   - **Bottom Sheet (`+` FAB)**:
     - **Server Photo Scan**: Client-side HTML5 Canvas image compressor (`compressImageFile`, max 1024px JPEG 80% ~120 KB) + Server/Hybrid nutrition analyzer + portion modifiers (`1x ปกติ`, `ลดข้าว`, `+โปรตีน`).
     - **Manual Meal**: Custom food entry with full `kcal`, `Protein (g)`, `Carbs (g)`, `Fat (g)` inputs.
     - **Realfit Burn**: Log active calories burned and average heart rate from the Realfit Smart Watch.

2. **`monitor.html`** — Server, Google Users & Google Drive Storage Monitor (Admin Console):
   - Real-time KPI cards: Server Status, Registered Google Users, Google Drive Quota (15 GB), and Total Photos/Compression Savings.
   - **Google Accounts (Gmail) & Access Control**: View each user's daily calorie/protein progress, `Approve` / `Block` access, or pre-whitelist new Gmail accounts (`+ เพิ่ม Gmail`).
   - **Google Drive Folder Tree**: Visualizes automatic folder separation by user, month, and date.
   - **Live Photo Upload & Folder Routing Log**: Tracks every scanned food photo, raw size vs compressed size, destination Drive folder path, and filename.

3. **`server.py`** — Local Python Backend Server (Port `8088`):
   - Endpoints:
     - `GET /api/monitor`
     - `POST /api/auth/google`
     - `POST /api/admin/users`
     - `POST /api/analyze-food`
     - `POST /api/sync-client`
     - `POST /api/storage-policy`
   - Persists all state to **`kiln_db.json`** automatically on every mutation.

4. **`google-drive-webhook.gs`** — Google Apps Script for real Google Drive folder creation & image upload:
   - Automatically organizes uploaded food images in the owner's Google Drive under:
     `/<RootFolder>/<Sex>_<Name>_<GmailPrefix>/<YYYY-MM>/<YYYY-MM-DD>/<ScanID>_<Time>_<Menu>_<Kcal>kcal.jpg`

---

## 3. Common Workflows When Resuming

### A. Start Local Python Server (Only when testing local backend)
```bash
python3 /Users/itdevops/Desktop/AU/antigravity/fitness-tracker/server.py
```
- Local Client URL: `http://localhost:8088/index.html`
- Local Monitor URL: `http://localhost:8088/monitor.html`

### B. Deploy Updates to GitHub Pages
Whenever `index.html`, `monitor.html`, or `kiln_db.json` is updated, push to GitHub Pages with:
```bash
cd /Users/itdevops/Desktop/AU/antigravity/fitness-tracker
git add .
git commit -m "Update KILN fitness tracker"
git push origin main
```
*(GitHub CLI `gh` is already authenticated as `playouer-cpu` with `gh auth setup-git` configured.)*
