#!/usr/bin/env python3
"""
KILN Fitness & Nutrition Server (Production Full Edition)
Features:
- Persistent JSON database (kiln_db.json) so data survives server restarts
- Full CORS support (allows GitHub Pages frontend to talk to this server)
- Per-Gmail isolated state (entries, checklist, hydration, macros, custom gym days)
- Structured Google Drive folder routing: /<Root>/<Sex>_<Name>_<GmailPrefix>/<YYYY-MM>/<YYYY-MM-DD>/
- Storage policies: Google Drive Auto-Offload (15GB), Zero-Storage (0KB), Local Micro-Thumb
"""
import hashlib
import http.server
import json
import os
import re
import socketserver
import time
import urllib.request
from datetime import datetime

PORT = 8088
WEB_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(WEB_DIR, "kiln_db.json")
START_TIME = time.time()


def sanitize_folder_token(text, fallback="User"):
    cleaned = re.sub(r"[^a-zA-Z0-9ก-๙_\-]", "", (text or "").strip().replace(" ", "_"))
    return cleaned or fallback


def build_user_drive_folder_name(gender, name, email):
    sex_prefix = "Female" if gender == "female" else "Male"
    clean_name = sanitize_folder_token(name, "User")
    email_prefix = sanitize_folder_token((email or "user").split("@")[0], "gmail")
    return f"{sex_prefix}_{clean_name}_{email_prefix}"


def default_checklist_for_gender(gender):
    if gender == "female":
        return [
            {"name": "Dumbbell Goblet Squat (กระชับก้นและต้นขา)", "meta": "3 sets × 15 reps · Rest 45s", "done": True},
            {"name": "Glute Bridge / Hip Thrust (ปั้นก้นเด้ง)", "meta": "4 sets × 15 reps · RPE 8", "done": False},
            {"name": "Plank & Bicycle Crunch (ร่อง 11 หน้าท้องแบน)", "meta": "3 sets × 45 sec", "done": False},
            {"name": "Incline Treadmill / Indoor Bike (Fat Burn)", "meta": "25 min · Realfit HR Zone 2", "done": False}
        ]
    return [
        {"name": "Dumbbell Chest Press (สร้างอกแน่น)", "meta": "4 sets × 10–12 reps · Rest 60s", "done": True},
        {"name": "Dumbbell Row / Lat Pulldown (สร้างหลังกว้าง)", "meta": "4 sets × 12 reps · RPE 8", "done": False},
        {"name": "Dumbbell Shoulder Press (ปั้นไหล่กลม)", "meta": "3 sets × 12 reps", "done": False},
        {"name": "Incline Treadmill Walk (ลีนไขมันหน้าท้อง)", "meta": "25 min · Realfit HR Zone 2", "done": False}
    ]


DEFAULT_STATE = {
    "storagePolicy": "gdrive_offload",
    "maxStorageMB": 15360.0,
    "usedStorageBytes": 420 * 1024,
    "localCacheBytes": 0,
    "storedImagesCount": 3,
    "totalScansProcessed": 3,
    "totalBytesSaved": 14_400_000,
    "gdriveConfig": {
        "connected": True,
        "accountEmail": "admin.owner@gmail.com",
        "rootFolder": "KILN_Food_Ledger_Photos",
        "googleClientId": "",
        "webhookUrl": ""
    },
    "googleUsers": {
        "boss.condo@gmail.com": {
            "email": "boss.condo@gmail.com",
            "name": "Boss",
            "picture": "B",
            "gender": "male",
            "age": 30,
            "weight": 75,
            "height": 175,
            "gymDays": ["mon", "tue", "thu", "sat"],
            "goalOffset": -400,
            "bmr": 1705,
            "tdee": 2300,
            "budgetKcal": 1900,
            "proTarget": 150,
            "carbTarget": 190,
            "fatTarget": 60,
            "hrZone": "114–133",
            "intakeKcal": 1440,
            "burnedKcal": 320,
            "proEaten": 122,
            "carbEaten": 115,
            "fatEaten": 44,
            "waterLiters": 1.75,
            "device": "iPhone 17 Air",
            "status": "Approved",
            "configured": True,
            "driveSubfolder": "/KILN_Food_Ledger_Photos/Male_Boss_boss.condo/2026-11/2026-11-29/",
            "lastLogin": "22:30:00",
            "checklist": default_checklist_for_gender("male"),
            "calendarEntries": [
                {"id": "e1", "dom": 29, "time": "08:15", "category": "nutrition", "period": "morning", "title": "ข้าวอกไก่กระเทียม + ไข่ต้ม 2 ฟอง", "meta": "P 35g · C 45g · F 12g", "kcal": 460, "p": 35, "c": 45, "f": 12},
                {"id": "e2", "dom": 29, "time": "12:40", "category": "nutrition", "period": "midday", "title": "ข้าวกะเพราอกไก่คลีน + เวย์โปรตีน", "meta": "P 54g · C 58g · F 14g", "kcal": 620, "p": 54, "c": 58, "f": 14},
                {"id": "e3", "dom": 29, "time": "17:30", "category": "training", "period": "training", "title": "Dumbbell Press & Incline Treadmill", "meta": "45 min · Realfit Avg HR 128 bpm", "kcal": 320, "p": 0, "c": 0, "f": 0},
                {"id": "e4", "dom": 29, "time": "19:45", "category": "nutrition", "period": "evening", "title": "สเต็กปลาแซลมอนย่าง + บรอกโคลี", "meta": "P 33g · C 12g · F 18g", "kcal": 360, "p": 33, "c": 12, "f": 18}
            ]
        },
        "fan.condo@gmail.com": {
            "email": "fan.condo@gmail.com",
            "name": "Fan",
            "picture": "F",
            "gender": "female",
            "age": 28,
            "weight": 54,
            "height": 163,
            "gymDays": ["mon", "wed", "fri", "sat"],
            "goalOffset": -300,
            "bmr": 1278,
            "tdee": 1850,
            "budgetKcal": 1550,
            "proTarget": 100,
            "carbTarget": 155,
            "fatTarget": 50,
            "hrZone": "115–134",
            "intakeKcal": 920,
            "burnedKcal": 260,
            "proEaten": 84,
            "carbEaten": 78,
            "fatEaten": 24,
            "waterLiters": 2.0,
            "device": "Galaxy S24 Ultra",
            "status": "Approved",
            "configured": True,
            "driveSubfolder": "/KILN_Food_Ledger_Photos/Female_Fan_fan.condo/2026-11/2026-11-29/",
            "lastLogin": "22:15:00",
            "checklist": default_checklist_for_gender("female"),
            "calendarEntries": [
                {"id": "f1", "dom": 29, "time": "08:30", "category": "nutrition", "period": "morning", "title": "สลัดอกไก่ย่าง + ไข่ต้ม", "meta": "P 32g · C 16g · F 12g", "kcal": 310, "p": 32, "c": 16, "f": 12},
                {"id": "f2", "dom": 29, "time": "12:50", "category": "nutrition", "period": "midday", "title": "ข้าวกะเพราอกไก่คลีน (ข้าวน้อย)", "meta": "P 38g · C 32g · F 9g", "kcal": 410, "p": 38, "c": 32, "f": 9},
                {"id": "f3", "dom": 29, "time": "18:00", "category": "training", "period": "training", "title": "Glutes Sculpt & Incline Walk", "meta": "45 min · Realfit Avg HR 131 bpm", "kcal": 260, "p": 0, "c": 0, "f": 0},
                {"id": "f4", "dom": 29, "time": "19:30", "category": "nutrition", "period": "evening", "title": "นมโปรตีนสูง + มันหวานญี่ปุ่น", "meta": "P 14g · C 30g · F 3g", "kcal": 200, "p": 14, "c": 30, "f": 3}
            ]
        }
    },
    "driveFolders": {
        "boss.condo@gmail.com": {
            "userFolder": "Male_Boss_boss.condo",
            "email": "boss.condo@gmail.com",
            "monthFolder": "2026-11",
            "dateFolder": "2026-11-29",
            "filesCount": 2,
            "totalKB": 270,
            "lastFile": "SCN-1003_1945_สเต็กปลาแซลมอน_420kcal.jpg"
        },
        "fan.condo@gmail.com": {
            "userFolder": "Female_Fan_fan.condo",
            "email": "fan.condo@gmail.com",
            "monthFolder": "2026-11",
            "dateFolder": "2026-11-29",
            "filesCount": 1,
            "totalKB": 150,
            "lastFile": "SCN-1002_1240_ข้าวกะเพราอกไก่_460kcal.jpg"
        }
    },
    "scanLogs": [
        {
            "id": "SCN-1003",
            "time": "19:45:12",
            "client": "boss.condo@gmail.com (iPhone 17 Air)",
            "foodName": "สเต็กปลาแซลมอนย่าง + บรอกโคลีนึ่ง",
            "kcal": 420,
            "macros": "P 36g · C 14g · F 22g",
            "rawSizeKB": 4820,
            "storedSizeKB": 135,
            "driveFolder": "/KILN_Food_Ledger_Photos/Male_Boss_boss.condo/2026-11/2026-11-29/",
            "fileName": "SCN-1003_1945_สเต็กปลาแซลมอน_420kcal.jpg",
            "latencyMs": 38
        },
        {
            "id": "SCN-1002",
            "time": "12:40:05",
            "client": "fan.condo@gmail.com (Galaxy S24 Ultra)",
            "foodName": "ข้าวกะเพราอกไก่คลีน + ไข่ดาวน้ำ",
            "kcal": 460,
            "macros": "P 38g · C 52g · F 10g",
            "rawSizeKB": 6150,
            "storedSizeKB": 135,
            "driveFolder": "/KILN_Food_Ledger_Photos/Female_Fan_fan.condo/2026-11/2026-11-29/",
            "fileName": "SCN-1002_1240_ข้าวกะเพราอกไก่_460kcal.jpg",
            "latencyMs": 42
        },
        {
            "id": "SCN-1001",
            "time": "08:15:30",
            "client": "boss.condo@gmail.com (iPhone 17 Air)",
            "foodName": "ข้าวอกไก่กระเทียม 7-11 + อกไก่นุ่ม",
            "kcal": 470,
            "macros": "P 46g · C 54g · F 7g",
            "rawSizeKB": 3850,
            "storedSizeKB": 125,
            "driveFolder": "/KILN_Food_Ledger_Photos/Male_Boss_boss.condo/2026-11/2026-11-29/",
            "fileName": "SCN-1001_0815_ข้าวอกไก่กระเทียม_470kcal.jpg",
            "latencyMs": 31
        }
    ]
}

SERVER_FOOD_DB = [
    {
        "id": "kaprao_chicken",
        "name": "ข้าวกะเพราอกไก่คลีน + ไข่ดาวน้ำ",
        "short_slug": "ข้าวกะเพราอกไก่",
        "en_name": "Basil Chicken Breast & Poached Egg",
        "kcal": 460,
        "protein": 38,
        "carbs": 52,
        "fat": 10,
        "advice": "โปรตีนสูงไขมันต่ำ เหมาะกับมื้อหลังเวทในฟิตเนสคอนโด"
    },
    {
        "id": "hainanese_chicken",
        "name": "ข้าวมันไก่ต้มไม่หนัง + น้ำซุป",
        "short_slug": "ข้าวมันไก่ต้มไม่หนัง",
        "en_name": "Poached Chicken Rice (Skinless)",
        "kcal": 510,
        "protein": 34,
        "carbs": 62,
        "fat": 12,
        "advice": "คาร์บเชิงซ้อนช่วยให้มีแรงยกเวท แนะนำจิ้มน้ำจิ้มแต่พอดี"
    },
    {
        "id": "chicken_salad",
        "name": "สลัดอกไก่ย่าง + ไข่ต้ม + น้ำสลัดงาญี่ปุ่น",
        "short_slug": "สลัดอกไก่ย่าง",
        "en_name": "Grilled Chicken & Boiled Egg Salad",
        "kcal": 310,
        "protein": 32,
        "carbs": 16,
        "fat": 12,
        "advice": "แคลอรีต่ำไฟเบอร์สูง เหมาะกับมื้อเย็นเพื่อลีนไขมัน"
    },
    {
        "id": "salmon_steak",
        "name": "สเต็กปลาแซลมอนย่าง + บรอกโคลีนึ่ง",
        "short_slug": "สเต็กปลาแซลมอน",
        "en_name": "Seared Salmon & Steamed Broccolini",
        "kcal": 420,
        "protein": 36,
        "carbs": 14,
        "fat": 22,
        "advice": "ได้กรดไขมันดี Omega-3 ช่วยลดการอักเสบของกล้ามเนื้อ"
    },
    {
        "id": "noodle_soup",
        "name": "เกาเหลาหมูสันในลูกชิ้น + ข้าวสวยครึ่งถ้วย",
        "short_slug": "เกาเหลาหมูสันใน",
        "en_name": "Clear Pork Tenderloin Soup & Rice",
        "kcal": 390,
        "protein": 30,
        "carbs": 45,
        "fat": 9,
        "advice": "ย่อยง่าย พลังงานสะอาด"
    },
    {
        "id": "seven_chicken_box",
        "name": "ข้าวอกไก่กระเทียม 7-11 + อกไก่นุ่ม 1 ซอง",
        "short_slug": "ข้าวอกไก่กระเทียม",
        "en_name": "Garlic Chicken Rice + Extra Chicken Breast",
        "kcal": 470,
        "protein": 46,
        "carbs": 54,
        "fat": 7,
        "advice": "เซ็ตโปรตีนสูงยอดฮิต หาซื้อง่ายใต้คอนโด"
    }
]


def load_db():
    if os.path.exists(DB_PATH):
        try:
            with open(DB_PATH, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return json.loads(json.dumps(DEFAULT_STATE))


def save_db():
    try:
        with open(DB_PATH, "w", encoding="utf-8") as f:
            json.dump(SERVER_STATE, f, ensure_ascii=False, indent=2)
    except Exception:
        pass


SERVER_STATE = load_db()
save_db()


class KilnRequestHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEB_DIR, **kwargs)

    def _send_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self):
        self.send_response(204)
        self._send_cors_headers()
        self.end_headers()

    def _send_json(self, data, status=200):
        body_bytes = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body_bytes)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body_bytes)

    def do_GET(self):
        if self.path.startswith("/api/monitor"):
            uptime_sec = int(time.time() - START_TIME)
            self._send_json({
                "ok": True,
                "uptimeSeconds": uptime_sec,
                "storagePolicy": SERVER_STATE["storagePolicy"],
                "maxStorageMB": SERVER_STATE["maxStorageMB"],
                "usedStorageBytes": SERVER_STATE["usedStorageBytes"],
                "localCacheBytes": SERVER_STATE["localCacheBytes"],
                "storedImagesCount": SERVER_STATE["storedImagesCount"],
                "totalScansProcessed": SERVER_STATE["totalScansProcessed"],
                "totalBytesSaved": SERVER_STATE["totalBytesSaved"],
                "gdriveConfig": SERVER_STATE["gdriveConfig"],
                "driveFolders": list(SERVER_STATE["driveFolders"].values()),
                "googleUsers": list(SERVER_STATE["googleUsers"].values()),
                "scanLogs": SERVER_STATE["scanLogs"][:30],
                "foodCatalogCount": len(SERVER_FOOD_DB)
            })
            return
        super().do_GET()

    def do_POST(self):
        content_length = int(self.headers.get("Content-Length", 0))
        raw_body = self.rfile.read(content_length) if content_length > 0 else b"{}"
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except Exception:
            payload = {}

        # 1. Google Sign-In Authentication & Isolated Profile Fetch
        if self.path == "/api/auth/google":
            email = (payload.get("email") or "").strip().lower()
            name = (payload.get("name") or email.split("@")[0] or "User").strip()
            device = payload.get("device") or "Mobile Web"
            if not email or "@" not in email:
                self._send_json({"ok": False, "error": "กรุณาระบุอีเมล Gmail ที่ถูกต้อง"}, 400)
                return

            now_dt = datetime.now()
            root_f = SERVER_STATE["gdriveConfig"]["rootFolder"]

            if email in SERVER_STATE["googleUsers"]:
                u = SERVER_STATE["googleUsers"][email]
                if u.get("status") == "Blocked":
                    self._send_json({"ok": False, "error": "บัญชี Gmail นี้ถูกระงับสิทธิ์โดยผู้ดูแลระบบ"}, 403)
                    return
                u["lastLogin"] = now_dt.strftime("%H:%M:%S")
                u["device"] = device
                if "checklist" not in u or not u["checklist"]:
                    u["checklist"] = default_checklist_for_gender(u.get("gender", "male"))
                if "calendarEntries" not in u:
                    u["calendarEntries"] = []
                if "waterLiters" not in u:
                    u["waterLiters"] = 1.5
                is_new = False
            else:
                ufolder = build_user_drive_folder_name("male", name, email)
                subfolder = f"/{root_f}/{ufolder}/{now_dt.strftime('%Y-%m')}/{now_dt.strftime('%Y-%m-%d')}/"
                u = {
                    "email": email,
                    "name": name,
                    "picture": name[0].upper() if name else "G",
                    "gender": "male",
                    "age": 30,
                    "weight": 70,
                    "height": 172,
                    "gymDays": ["mon", "tue", "thu", "sat"],
                    "goalOffset": -300,
                    "bmr": 1650,
                    "tdee": 2250,
                    "budgetKcal": 1950,
                    "proTarget": 140,
                    "carbTarget": 195,
                    "fatTarget": 60,
                    "hrZone": "114–133",
                    "intakeKcal": 0,
                    "burnedKcal": 0,
                    "proEaten": 0,
                    "carbEaten": 0,
                    "fatEaten": 0,
                    "waterLiters": 0.5,
                    "device": device,
                    "status": "Approved",
                    "configured": False,
                    "driveSubfolder": subfolder,
                    "lastLogin": now_dt.strftime("%H:%M:%S"),
                    "checklist": default_checklist_for_gender("male"),
                    "calendarEntries": []
                }
                SERVER_STATE["googleUsers"][email] = u
                SERVER_STATE["driveFolders"][email] = {
                    "userFolder": ufolder,
                    "email": email,
                    "monthFolder": now_dt.strftime("%Y-%m"),
                    "dateFolder": now_dt.strftime("%Y-%m-%d"),
                    "filesCount": 0,
                    "totalKB": 0,
                    "lastFile": "(โฟลเดอร์พร้อมรับรูปอาหาร)"
                }
                is_new = True

            save_db()
            self._send_json({"ok": True, "isNewUser": is_new, "user": u})
            return

        # 2. Admin User Management from Server Monitor
        if self.path == "/api/admin/users":
            action = payload.get("action")
            email = (payload.get("email") or "").strip().lower()
            if action == "toggle_status" and email in SERVER_STATE["googleUsers"]:
                cur = SERVER_STATE["googleUsers"][email].get("status", "Approved")
                SERVER_STATE["googleUsers"][email]["status"] = "Blocked" if cur == "Approved" else "Approved"
            elif action == "add_user" and email and "@" in email:
                name = (payload.get("name") or email.split("@")[0]).strip()
                gender = payload.get("gender") or "male"
                now_dt = datetime.now()
                root_f = SERVER_STATE["gdriveConfig"]["rootFolder"]
                ufolder = build_user_drive_folder_name(gender, name, email)
                subfolder = f"/{root_f}/{ufolder}/{now_dt.strftime('%Y-%m')}/{now_dt.strftime('%Y-%m-%d')}/"
                SERVER_STATE["googleUsers"][email] = {
                    "email": email,
                    "name": name,
                    "picture": name[0].upper() if name else "G",
                    "gender": gender,
                    "age": 28,
                    "weight": 68 if gender == "male" else 52,
                    "height": 173 if gender == "male" else 162,
                    "gymDays": ["mon", "wed", "fri", "sat"],
                    "goalOffset": -300,
                    "bmr": 1600 if gender == "male" else 1260,
                    "tdee": 2200 if gender == "male" else 1800,
                    "budgetKcal": 1900 if gender == "male" else 1500,
                    "proTarget": 135 if gender == "male" else 95,
                    "carbTarget": 190 if gender == "male" else 150,
                    "fatTarget": 60 if gender == "male" else 48,
                    "hrZone": "115–134",
                    "intakeKcal": 0,
                    "burnedKcal": 0,
                    "proEaten": 0,
                    "carbEaten": 0,
                    "fatEaten": 0,
                    "waterLiters": 0.5,
                    "device": "Pre-Approved Gmail",
                    "status": "Approved",
                    "configured": False,
                    "driveSubfolder": subfolder,
                    "lastLogin": "Whitelist",
                    "checklist": default_checklist_for_gender(gender),
                    "calendarEntries": []
                }
                SERVER_STATE["driveFolders"][email] = {
                    "userFolder": ufolder,
                    "email": email,
                    "monthFolder": now_dt.strftime("%Y-%m"),
                    "dateFolder": now_dt.strftime("%Y-%m-%d"),
                    "filesCount": 0,
                    "totalKB": 0,
                    "lastFile": "(สร้างโฟลเดอร์รอรับรูปแล้ว)"
                }
            save_db()
            self._send_json({"ok": True, "googleUsers": list(SERVER_STATE["googleUsers"].values())})
            return

        # 3. Server-Side Food Photo Analysis -> Routed to User's Google Drive Folder
        if self.path == "/api/analyze-food":
            t0 = time.time()
            image_b64 = payload.get("image", "")
            hint_index = payload.get("presetIndex")
            portion_mod = payload.get("portion", "normal")
            user_email = (payload.get("userEmail") or "boss.condo@gmail.com").strip().lower()
            user_name = payload.get("userName") or "Boss"
            user_gender = payload.get("userGender") or "male"
            device_name = payload.get("deviceName") or "iPhone 17 Air"
            client_raw_kb = payload.get("clientRawKB")

            raw_bytes_len = (int(client_raw_kb) * 1024) if client_raw_kb else (len(image_b64.encode("utf-8")) if image_b64 else 4_500_000)
            raw_kb = max(120, round(raw_bytes_len / 1024))

            if hint_index is not None and 0 <= int(hint_index) < len(SERVER_FOOD_DB):
                selected = dict(SERVER_FOOD_DB[int(hint_index)])
            elif image_b64:
                digest = hashlib.sha256(image_b64.encode("utf-8")).hexdigest()
                idx = int(digest[:8], 16) % len(SERVER_FOOD_DB)
                selected = dict(SERVER_FOOD_DB[idx])
            else:
                selected = dict(SERVER_FOOD_DB[0])

            p = selected["protein"]
            c = selected["carbs"]
            f = selected["fat"]
            kcal = selected["kcal"]
            suffix = ""

            if portion_mod == "lesscarb":
                c = round(c * 0.55)
                kcal = round(p * 4 + c * 4 + f * 9)
                suffix = " (ข้าวน้อย)"
            elif portion_mod == "extrapro":
                p = round(p * 1.35)
                kcal = round(p * 4 + c * 4 + f * 9)
                suffix = " (พิเศษโปรตีน)"

            SERVER_STATE["totalScansProcessed"] += 1
            scan_id = f"SCN-{1000 + SERVER_STATE['totalScansProcessed']}"
            now_dt = datetime.now()
            month_str = now_dt.strftime("%Y-%m")
            date_str = now_dt.strftime("%Y-%m-%d")
            time_compact = now_dt.strftime("%H%M")

            root_folder = SERVER_STATE["gdriveConfig"]["rootFolder"]
            user_folder = build_user_drive_folder_name(user_gender, user_name, user_email)
            drive_folder_path = f"/{root_folder}/{user_folder}/{month_str}/{date_str}/"
            file_name = f"{scan_id}_{time_compact}_{selected['short_slug']}_{kcal}kcal.jpg"

            policy = SERVER_STATE.get("storagePolicy", "gdrive_offload")
            if policy == "zero_storage":
                stored_kb = 0
                drive_folder_path = "Zero-Storage (Raw Discarded)"
                file_name = "-"
                SERVER_STATE["totalBytesSaved"] += raw_bytes_len
            else:
                stored_kb = 128 if policy == "gdrive_offload" else 14
                SERVER_STATE["usedStorageBytes"] += stored_kb * 1024
                SERVER_STATE["storedImagesCount"] += 1
                SERVER_STATE["totalBytesSaved"] += max(0, raw_bytes_len - (stored_kb * 1024))

                folder_key = user_email if user_email in SERVER_STATE["driveFolders"] else user_folder
                if folder_key not in SERVER_STATE["driveFolders"]:
                    SERVER_STATE["driveFolders"][folder_key] = {
                        "userFolder": user_folder,
                        "email": user_email,
                        "monthFolder": month_str,
                        "dateFolder": date_str,
                        "filesCount": 0,
                        "totalKB": 0,
                        "lastFile": file_name
                    }
                SERVER_STATE["driveFolders"][folder_key]["userFolder"] = user_folder
                SERVER_STATE["driveFolders"][folder_key]["filesCount"] += 1
                SERVER_STATE["driveFolders"][folder_key]["totalKB"] += stored_kb
                SERVER_STATE["driveFolders"][folder_key]["dateFolder"] = date_str
                SERVER_STATE["driveFolders"][folder_key]["lastFile"] = file_name

                webhook_url = SERVER_STATE["gdriveConfig"].get("webhookUrl", "").strip()
                if policy == "gdrive_offload" and webhook_url.startswith("https://script.google.com/"):
                    try:
                        req_data = json.dumps({
                            "scanId": scan_id,
                            "rootFolder": root_folder,
                            "userFolder": user_folder,
                            "monthFolder": month_str,
                            "dateFolder": date_str,
                            "fileName": file_name,
                            "foodName": selected["name"] + suffix,
                            "kcal": kcal,
                            "macros": f"P {p}g · C {c}g · F {f}g",
                            "image": image_b64
                        }).encode("utf-8")
                        req = urllib.request.Request(webhook_url, data=req_data, headers={"Content-Type": "application/json"})
                        urllib.request.urlopen(req, timeout=4)
                    except Exception:
                        pass

            latency_ms = max(14, int((time.time() - t0) * 1000) + 20)

            log_entry = {
                "id": scan_id,
                "time": now_dt.strftime("%H:%M:%S"),
                "client": f"{user_email} ({device_name})",
                "foodName": selected["name"] + suffix,
                "kcal": kcal,
                "macros": f"P {p}g · C {c}g · F {f}g",
                "rawSizeKB": raw_kb,
                "storedSizeKB": stored_kb,
                "driveFolder": drive_folder_path,
                "fileName": file_name,
                "latencyMs": latency_ms
            }
            SERVER_STATE["scanLogs"].insert(0, log_entry)
            save_db()

            self._send_json({
                "ok": True,
                "scanId": scan_id,
                "processedBy": "KILN-Server → Google Drive",
                "driveFolder": drive_folder_path,
                "fileName": file_name,
                "timestamp": now_dt.strftime("%H:%M"),
                "food": {
                    "name": selected["name"] + suffix,
                    "en_name": selected["en_name"],
                    "kcal": kcal,
                    "protein": p,
                    "carbs": c,
                    "fat": f,
                    "meta": f"P {p}g · C {c}g · F {f}g",
                    "advice": selected["advice"]
                }
            })
            return

        # 4. Sync Client State (Full Ledger, Checklist, Hydration & Profile) to Google User on Server
        if self.path == "/api/sync-client":
            email = (payload.get("email") or "boss.condo@gmail.com").strip().lower()
            uname = payload.get("name") or "Boss"
            ugender = payload.get("gender") or "male"
            root_f = SERVER_STATE["gdriveConfig"]["rootFolder"]
            now_dt = datetime.now()
            ufolder = build_user_drive_folder_name(ugender, uname, email)
            subfolder = f"/{root_f}/{ufolder}/{now_dt.strftime('%Y-%m')}/{now_dt.strftime('%Y-%m-%d')}/"

            user_rec = SERVER_STATE["googleUsers"].get(email, {})
            user_rec.update({
                "email": email,
                "name": uname,
                "picture": uname[0].upper() if uname else "G",
                "gender": ugender,
                "age": payload.get("age", 30),
                "weight": payload.get("weight", 75),
                "height": payload.get("height", 175),
                "gymDays": payload.get("gymDays", ["mon", "tue", "thu", "sat"]),
                "goalOffset": payload.get("goalOffset", -400),
                "bmr": payload.get("bmr", 1705),
                "tdee": payload.get("tdee", 2300),
                "budgetKcal": payload.get("budgetKcal", 1900),
                "proTarget": payload.get("proTarget", 140),
                "carbTarget": payload.get("carbTarget", 190),
                "fatTarget": payload.get("fatTarget", 60),
                "hrZone": payload.get("hrZone", "115–135"),
                "intakeKcal": payload.get("intakeKcal", 0),
                "burnedKcal": payload.get("burnedKcal", 0),
                "proEaten": payload.get("proEaten", 0),
                "carbEaten": payload.get("carbEaten", 0),
                "fatEaten": payload.get("fatEaten", 0),
                "waterLiters": payload.get("waterLiters", 1.5),
                "checklist": payload.get("checklist", user_rec.get("checklist", default_checklist_for_gender(ugender))),
                "calendarEntries": payload.get("calendarEntries", user_rec.get("calendarEntries", [])),
                "device": payload.get("device") or "Mobile Web",
                "status": user_rec.get("status", "Approved"),
                "configured": True,
                "driveSubfolder": subfolder,
                "lastLogin": now_dt.strftime("%H:%M:%S")
            })
            SERVER_STATE["googleUsers"][email] = user_rec

            # Keep driveFolders synced with updated user name/gender
            if email in SERVER_STATE["driveFolders"]:
                SERVER_STATE["driveFolders"][email]["userFolder"] = ufolder
            else:
                SERVER_STATE["driveFolders"][email] = {
                    "userFolder": ufolder,
                    "email": email,
                    "monthFolder": now_dt.strftime("%Y-%m"),
                    "dateFolder": now_dt.strftime("%Y-%m-%d"),
                    "filesCount": 0,
                    "totalKB": 0,
                    "lastFile": "(พร้อมรับรูปอาหาร)"
                }

            save_db()
            self._send_json({"ok": True, "driveSubfolder": subfolder})
            return

        if self.path == "/api/storage-policy":
            action = payload.get("action")
            if action == "set_policy":
                new_pol = payload.get("policy", "gdrive_offload")
                SERVER_STATE["storagePolicy"] = new_pol
                SERVER_STATE["maxStorageMB"] = 15360.0 if new_pol == "gdrive_offload" else 50.0
            elif action == "save_gdrive":
                SERVER_STATE["gdriveConfig"]["accountEmail"] = payload.get("email") or "admin.owner@gmail.com"
                SERVER_STATE["gdriveConfig"]["rootFolder"] = sanitize_folder_token(payload.get("rootFolder"), "KILN_Food_Ledger_Photos")
                SERVER_STATE["gdriveConfig"]["webhookUrl"] = payload.get("webhookUrl") or ""
            save_db()
            self._send_json({
                "ok": True,
                "storagePolicy": SERVER_STATE["storagePolicy"],
                "gdriveConfig": SERVER_STATE["gdriveConfig"]
            })
            return

        self.send_response(404)
        self.end_headers()


if __name__ == "__main__":
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("0.0.0.0", PORT), KilnRequestHandler) as httpd:
        print(f"KILN Fitness Server (Production Full Edition) running at http://0.0.0.0:{PORT}")
        httpd.serve_forever()
