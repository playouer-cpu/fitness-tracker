/* KILN Fitness & Nutrition Tracker — Real Google OAuth 2.0 + Google Drive Sync */

const DRIVE_SCOPE = 'openid email profile https://www.googleapis.com/auth/drive.file';
const STORAGE_ACTIVE_USER_KEY = 'kiln_active_google_user_v3';
const STORAGE_CLIENT_ID_KEY = 'kiln_google_client_id';
const STORAGE_AI_PROVIDER_KEY = 'kiln_ai_provider_v1';
const STORAGE_AI_SECRET_KEY = 'kiln_ai_secret_v1';
const DRIVE_DATA_FILENAME = 'kiln_data.json';

const FOOD_AI_PROMPT = `You are a strict Thai nutritionist and anti-cheat food image verifier for a fitness tracker app.
Analyze the attached image carefully and respond ONLY with valid JSON matching this exact schema:
{
  "is_food": true or false,
  "confidence": number between 0.0 and 1.0,
  "reject_reason": "Thai explanation if is_food is false, otherwise empty string",
  "food_name": "Accurate Thai dish or drink name (e.g. ข้าวกะเพราหมูกรอบ + ไข่ดาว), empty string if not food",
  "portion_desc": "Estimated Thai portion size (e.g. 1 จาน · ข้าว 1.5 ทัพพี · หมูกรอบ 80g)",
  "kcal": integer total estimated calories,
  "protein": integer grams,
  "carbs": integer grams,
  "fat": integer grams,
  "advice": "Short 1-sentence Thai nutrition feedback"
}
Strict rules:
- If the photo does NOT clearly show real edible food, snacks, or drinks (e.g., desk, keyboard, wall, floor, face/person, pet, random object, screenshot, blank image), you MUST return "is_food": false and explain clearly in Thai in "reject_reason".
- Be realistic with Thai food calories: include cooking oil, sauces, coconut milk, fried batter, rice, and sugar. Do not underestimate.`;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getDriveRootFolderName() {
  return (window.KILN_CONFIG && window.KILN_CONFIG.DRIVE_ROOT_FOLDER) || 'KILN_Fitness_Tracker';
}

function getGoogleClientId() {
  const fromConfig = (window.KILN_CONFIG && window.KILN_CONFIG.GOOGLE_CLIENT_ID || '').trim();
  if (fromConfig) return fromConfig;
  return (localStorage.getItem(STORAGE_CLIENT_ID_KEY) || '').trim();
}

// Clear old v1/v2 demo/mock localStorage keys so Boss/Fan sample accounts never reappear
(function purgeLegacyMockStorage() {
  ['kiln_google_user_state_v2', 'kiln_gh_users_db_v1', 'kiln_gh_scans_v1'].forEach((k) => {
    try { localStorage.removeItem(k); } catch (_) {}
  });
})();

// ============================================================================
// 1. REAL LOCAL DATE HELPERS (No hardcoded dates)
// ============================================================================
const WEEK_DAYS = [
  { id: 'mon', dow: 'M', th: 'จ.', full: 'Monday', jsDay: 1 },
  { id: 'tue', dow: 'T', th: 'อ.', full: 'Tuesday', jsDay: 2 },
  { id: 'wed', dow: 'W', th: 'พ.', full: 'Wednesday', jsDay: 3 },
  { id: 'thu', dow: 'T', th: 'พฤ.', full: 'Thursday', jsDay: 4 },
  { id: 'fri', dow: 'F', th: 'ศ.', full: 'Friday', jsDay: 5 },
  { id: 'sat', dow: 'S', th: 'ส.', full: 'Saturday', jsDay: 6 },
  { id: 'sun', dow: 'S', th: 'อา.', full: 'Sunday', jsDay: 0 }
];

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function formatYmd(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseYmd(ymd) {
  const [y, m, d] = (ymd || getTodayYmd()).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function getTodayYmd() {
  return formatYmd(new Date());
}

function clampYmdToToday(ymd) {
  const todayYmd = getTodayYmd();
  if (!ymd || ymd > todayYmd) return todayYmd;
  return ymd;
}

function getCurrentTimeHm() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function getCurrentMealPeriod() {
  const h = new Date().getHours();
  if (h < 11) return 'morning';
  if (h < 16) return 'midday';
  return 'evening';
}

function formatEyebrowDate(ymd) {
  const dt = parseYmd(ymd);
  const isToday = ymd === getTodayYmd();
  return `${DAY_FULL[dt.getDay()]} · ${dt.getDate()} ${MONTH_SHORT[dt.getMonth()]}${isToday ? '' : ' (History)'}`;
}

function getWeekDatesContaining(ymd) {
  const dt = parseYmd(ymd);
  const day = dt.getDay(); // 0=Sun..6=Sat
  const diffToMon = (day + 6) % 7;
  const mon = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() - diffToMon);
  return WEEK_DAYS.map((wd, idx) => {
    const cur = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + idx);
    return { ...wd, dom: cur.getDate(), ymd: formatYmd(cur) };
  });
}

function getDayIdFromYmd(ymd) {
  const dt = parseYmd(ymd);
  const found = WEEK_DAYS.find((w) => w.jsDay === dt.getDay());
  return found ? found.id : 'mon';
}

// ============================================================================
// 2. WORKOUT & QUICK MENU CATALOG
// ============================================================================
const WORKOUT_TEMPLATES = {
  male: [
    {
      title: 'Upper Push & Pull (อก / หลัง / ไหล่)',
      sets: '14 sets · 45 min',
      desc: 'Dumbbell Chest Press, Row, Shoulder Press + Incline Treadmill 20m',
      exercises: [
        { name: 'Dumbbell Chest Press (สร้างอกแน่น)', meta: '4 sets × 10–12 reps · Rest 60s', done: false },
        { name: 'Dumbbell Row / Lat Pulldown (สร้างหลังกว้าง)', meta: '4 sets × 12 reps · RPE 8', done: false },
        { name: 'Dumbbell Shoulder Press (ปั้นไหล่กลม)', meta: '3 sets × 12 reps', done: false },
        { name: 'Incline Treadmill Walk (ลีนไขมันหน้าท้อง)', meta: '20 min · Realfit HR Zone 2', done: false }
      ]
    },
    {
      title: 'Lower Body & Core (ขา / หน้าท้อง)',
      sets: '12 sets · 45 min',
      desc: 'Goblet Squat, Dumbbell Lunge, Plank + Indoor Cycling 15m',
      exercises: [
        { name: 'Dumbbell Goblet Squat (ต้นขาและสะโพก)', meta: '4 sets × 12 reps · Rest 60s', done: false },
        { name: 'Dumbbell Lunges (ขาแน่นทรงสวย)', meta: '3 sets × 10 reps/side', done: false },
        { name: 'Plank & Leg Raises (แกนกลางลำตัว)', meta: '3 sets × 45–60 sec', done: false },
        { name: 'Indoor Cycling (Fat Burn)', meta: '15 min · Realfit HR Zone 2', done: false }
      ]
    },
    {
      title: 'Hypertrophy Upper + Zone 2 Walk',
      sets: '14 sets · 50 min',
      desc: 'Incline Dumbbell Press, Bicep Curl, Tricep Extension + Treadmill',
      exercises: [
        { name: 'Incline Dumbbell Press (อกบน)', meta: '4 sets × 10–12 reps', done: false },
        { name: 'Dumbbell Bicep Curl (หน้าแขน)', meta: '3 sets × 12 reps', done: false },
        { name: 'Overhead Tricep Extension (หลังแขน)', meta: '3 sets × 12 reps', done: false },
        { name: 'Incline Treadmill Walk', meta: '25 min · Realfit HR Zone 2', done: false }
      ]
    },
    {
      title: 'Full Body Metabolic Conditioning',
      sets: '15 sets · 45 min',
      desc: 'Full Body Dumbbell Circuit + Realfit Zone 2 Cardio 25m',
      exercises: [
        { name: 'Dumbbell Thruster / Clean & Press', meta: '4 sets × 12 reps', done: false },
        { name: 'Renegade Row + Push-Up', meta: '3 sets × 10 reps', done: false },
        { name: 'Kettlebell / Dumbbell Swing', meta: '4 sets × 15 reps', done: false },
        { name: 'Zone 2 Cardio Finisher', meta: '25 min · Realfit HR Zone 2', done: false }
      ]
    }
  ],
  female: [
    {
      title: 'Glutes & Lower Sculpt (ปั้นก้น & ขาเรียว)',
      sets: '14 sets · 45 min',
      desc: 'Goblet Squat, Hip Thrust, Lunges + Incline Treadmill 20m',
      exercises: [
        { name: 'Dumbbell Goblet Squat (กระชับก้นและต้นขา)', meta: '3 sets × 15 reps · Rest 45s', done: false },
        { name: 'Glute Bridge / Hip Thrust (ปั้นก้นเด้ง)', meta: '4 sets × 15 reps · RPE 8', done: false },
        { name: 'Reverse Lunges (ขาเรียวกระชับ)', meta: '3 sets × 12 reps/side', done: false },
        { name: 'Incline Treadmill Walk (Fat Burn)', meta: '20 min · Realfit HR Zone 2', done: false }
      ]
    },
    {
      title: 'Upper Toning & Core Line 11',
      sets: '12 sets · 45 min',
      desc: 'Dumbbell Row, Shoulder Press, Plank & Bicycle Crunch + Bike 15m',
      exercises: [
        { name: 'Dumbbell Row (กระชับแผ่นหลัง)', meta: '3 sets × 15 reps', done: false },
        { name: 'Light Dumbbell Shoulder Press (ไหล่กระชับ)', meta: '3 sets × 15 reps', done: false },
        { name: 'Plank & Bicycle Crunch (ร่อง 11 หน้าท้องแบน)', meta: '3 sets × 45 sec', done: false },
        { name: 'Indoor Bike (Fat Burn)', meta: '15 min · Realfit HR Zone 2', done: false }
      ]
    },
    {
      title: 'Hamstrings, Glutes & Fat Burn',
      sets: '14 sets · 45 min',
      desc: 'Romanian Deadlift, Sumo Squat + Realfit Zone 2 Walk 25m',
      exercises: [
        { name: 'Dumbbell Romanian Deadlift (หลังขา & ก้น)', meta: '4 sets × 12 reps', done: false },
        { name: 'Sumo Squat (ต้นขาด้านใน)', meta: '3 sets × 15 reps', done: false },
        { name: 'Glute Kickback', meta: '3 sets × 15 reps/side', done: false },
        { name: 'Realfit Zone 2 Walk', meta: '25 min · Realfit HR Zone 2', done: false }
      ]
    },
    {
      title: 'Full Body Sculpt & Cardio Zone 2',
      sets: '12 sets · 45 min',
      desc: 'Full Body Toning + Incline Walk / Indoor Cycling 30m',
      exercises: [
        { name: 'Squat to Shoulder Press', meta: '3 sets × 12 reps', done: false },
        { name: 'Tricep Kickback (กระชับท้องแขน)', meta: '3 sets × 15 reps', done: false },
        { name: 'Dead Bug Core Stability', meta: '3 sets × 12 reps', done: false },
        { name: 'Incline Walk / Indoor Cycling', meta: '30 min · Realfit HR Zone 2', done: false }
      ]
    }
  ]
};

const REST_DAY_CHECKLIST = [
  { name: 'Active Recovery Walk (เดินผ่อนคลาย)', meta: '8,000+ steps · Realfit Watch', done: false },
  { name: 'Mobility & Stretching (ยืดเหยียดกล้ามเนื้อ)', meta: '10–15 min · คลายความตึงล้า', done: false },
  { name: 'Hydration Target (ดื่มน้ำให้ถึงเป้า)', meta: '2.0–2.5L ตลอดทั้งวัน', done: false }
];

function getWorkoutPlanForDayId(dayId, gender, gymDays) {
  const days = gymDays || [];
  const gymOrder = WEEK_DAYS.map((w) => w.id).filter((id) => days.includes(id));
  const idx = gymOrder.indexOf(dayId);
  if (idx === -1) {
    return { isGym: false, title: 'Active Recovery (วันพักฟื้นกล้ามเนื้อ)', exercises: REST_DAY_CHECKLIST };
  }
  const rot = WORKOUT_TEMPLATES[gender] || WORKOUT_TEMPLATES.male;
  const tpl = rot[idx % rot.length];
  return { isGym: true, title: tpl.title, exercises: tpl.exercises };
}

function defaultChecklistForYmd(ymd) {
  const dayId = getDayIdFromYmd(ymd);
  const plan = getWorkoutPlanForDayId(dayId, state.gender, state.gymDays);
  return plan.exercises.map((ex) => ({ ...ex, done: false }));
}

// ============================================================================
// 3. CLEAN USER STATE (Zero hardcoded sample accounts or fake meals)
// ============================================================================
function createEmptyUserState(profile = {}) {
  const email = (profile.email || '').trim().toLowerCase();
  const name = (profile.name || '').trim();
  const picture = profile.picture || '';
  return {
    signedIn: Boolean(email),
    name,
    gmail: email,
    picture,
    gender: 'male',
    age: 30,
    weight: 70,
    height: 172,
    gymDays: ['mon', 'wed', 'fri', 'sat'],
    goalOffset: -300,
    bmr: 1650,
    tdee: 2250,
    budgetKcal: 1950,
    proTarget: 140,
    carbTarget: 195,
    fatTarget: 60,
    hrZone: '114–133',
    configured: false,
    dailyWater: {},      // { 'YYYY-MM-DD': 1.25 }
    dailyChecklist: {},  // { 'YYYY-MM-DD': [...] }
    calendarEntries: [], // [{ id, ymd, time, category, period, title, meta, kcal, p, c, f, driveWebViewLink, driveFileName }]
    driveUploads: [],    // [{ id, ymd, time, foodName, kcal, macros, fileName, driveFolder, webViewLink, sizeKB }]
    driveConnectedBefore: false,
    updatedAt: Date.now()
  };
}

let state = createEmptyUserState();
let selectedYmd = getTodayYmd();
let calViewYear = new Date().getFullYear();
let calViewMonth = new Date().getMonth(); // 0..11
let currentView = 'ledger';
let currentLogFilter = 'all';

// Derived daily totals for selectedYmd
let dayTotals = { intakeKcal: 0, burnedKcal: 0, proEaten: 0, carbEaten: 0, fatEaten: 0 };

// Google OAuth & Drive Runtime Session
let oauthAccessToken = sessionStorage.getItem('kiln_oauth_access_token') || '';
let oauthTokenExpiry = Number(sessionStorage.getItem('kiln_oauth_token_expiry') || '0');
let driveRootFolderId = null;
let driveDataFileId = null;
let driveSyncTimer = null;
let driveSyncStatus = 'disconnected'; // 'disconnected' | 'syncing' | 'synced' | 'error'

// Pending photo state in bottom sheet
let pendingPhotoDataUrl = null;
let pendingPhotoSizeKB = 0;
let pendingPhotoRawKB = 0;
let selectedFoodDraft = null;

function hasValidDriveToken() {
  return Boolean(oauthAccessToken && Date.now() < oauthTokenExpiry);
}

function hasConnectedDriveBefore() {
  return Boolean(state && (state.driveConnectedBefore || (state.driveUploads && state.driveUploads.length > 0)));
}

function userStorageKey(email) {
  return `kiln_user_data_v3_${(email || '').trim().toLowerCase()}`;
}

function getWaterForDay(ymd) {
  const val = state.dailyWater && state.dailyWater[ymd];
  return typeof val === 'number' ? val : 0;
}

function getChecklistForDay(ymd) {
  if (!state.dailyChecklist) state.dailyChecklist = {};
  if (!state.dailyChecklist[ymd]) {
    state.dailyChecklist[ymd] = defaultChecklistForYmd(ymd);
  }
  return state.dailyChecklist[ymd];
}

function recalculateTotalsForDay(ymd) {
  const entries = (state.calendarEntries || []).filter((e) => e.ymd === ymd);
  let intake = 0, burned = 0, pro = 0, carb = 0, fat = 0;
  entries.forEach((e) => {
    if (e.category === 'training') {
      burned += Number(e.kcal) || 0;
    } else {
      intake += Number(e.kcal) || 0;
      pro += Number(e.p) || 0;
      carb += Number(e.c) || 0;
      fat += Number(e.f) || 0;
    }
  });
  dayTotals = { intakeKcal: intake, burnedKcal: burned, proEaten: pro, carbEaten: carb, fatEaten: fat };
}

// ============================================================================
// 4. REAL GOOGLE OAUTH 2.0 SIGN-IN (Google Identity Services)
// ============================================================================
function isInternalBypassEnabled() {
  return Boolean(window.KILN_CONFIG && window.KILN_CONFIG.INTERNAL_TEST_BYPASS);
}

function updateOAuthSetupVisibility() {
  const card = document.getElementById('oauth-setup-card');
  const input = document.getElementById('oauth-client-id-input');
  const bypassBtn = document.getElementById('internal-bypass-btn');
  const clientId = getGoogleClientId();
  const bypass = isInternalBypassEnabled();
  if (input && clientId && !input.value) input.value = clientId;
  if (bypassBtn) {
    bypassBtn.classList.toggle('hidden', !bypass);
  }
  if (card) {
    card.classList.toggle('hidden', Boolean(clientId) || bypass);
  }
}

function enterInternalTestMode() {
  sessionStorage.removeItem('kiln_signed_out_manual');
  const testProfile = {
    email: 'internal.test@kiln.local',
    name: 'Tester',
    picture: '',
    isInternalTest: true
  };
  localStorage.setItem(STORAGE_ACTIVE_USER_KEY, JSON.stringify(testProfile));

  const cachedRaw = localStorage.getItem(userStorageKey(testProfile.email));
  const loaded = cachedRaw ? JSON.parse(cachedRaw) : createEmptyUserState(testProfile);
  loaded.signedIn = true;
  loaded.gmail = testProfile.email;
  loaded.isInternalTest = true;
  if (!loaded.name) loaded.name = testProfile.name;

  state = loaded;
  selectedYmd = getTodayYmd();
  saveState();
  renderAll();
  switchView('ledger');
}

function toggleOAuthSetupCard() {
  const card = document.getElementById('oauth-setup-card');
  const input = document.getElementById('oauth-client-id-input');
  if (!card) return;
  if (input) input.value = getGoogleClientId();
  card.classList.toggle('hidden');
}

function saveClientIdFromUI() {
  const input = document.getElementById('oauth-client-id-input');
  const val = (input ? input.value : '').trim();
  const errEl = document.getElementById('auth-error-msg');
  if (!val || !val.includes('.apps.googleusercontent.com')) {
    if (errEl) errEl.textContent = 'Client ID ไม่ถูกต้อง (ต้องลงท้ายด้วย .apps.googleusercontent.com)';
    return;
  }
  localStorage.setItem(STORAGE_CLIENT_ID_KEY, val);
  if (errEl) errEl.textContent = '';
  updateOAuthSetupVisibility();
  startGoogleSignIn(false);
}

function setAuthButtonBusy(busy, text) {
  const btn = document.getElementById('google-signin-btn');
  const label = document.getElementById('google-signin-btn-text');
  if (btn) btn.disabled = busy;
  if (label) label.textContent = text || 'Continue with Google';
}

function startGoogleSignIn(forceAccountSelect = false) {
  const errEl = document.getElementById('auth-error-msg');
  if (errEl) errEl.textContent = '';

  const clientId = getGoogleClientId();
  if (!clientId) {
    updateOAuthSetupVisibility();
    const card = document.getElementById('oauth-setup-card');
    if (card) card.classList.remove('hidden');
    if (errEl) errEl.textContent = 'กรุณาใส่ Google OAuth Client ID ด้านล่างก่อนเริ่มใช้งาน';
    return;
  }

  if (!(window.google && window.google.accounts && window.google.accounts.oauth2)) {
    if (errEl) errEl.textContent = 'กำลังโหลด Google Sign-In... กรุณากดลองใหม่อีกครั้งใน 1–2 วินาที';
    return;
  }

  setAuthButtonBusy(true, 'กำลังเชื่อมต่อ Google...');

  const tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: DRIVE_SCOPE,
    callback: async (tokenResponse) => {
      if (tokenResponse.error) {
        setAuthButtonBusy(false, 'Continue with Google');
        if (errEl) errEl.textContent = `เข้าสู่ระบบไม่สำเร็จ: ${tokenResponse.error_description || tokenResponse.error}`;
        return;
      }

      oauthAccessToken = tokenResponse.access_token;
      const expiresInSec = Number(tokenResponse.expires_in) || 3500;
      oauthTokenExpiry = Date.now() + Math.max(60, expiresInSec - 60) * 1000;
      sessionStorage.setItem('kiln_oauth_access_token', oauthAccessToken);
      sessionStorage.setItem('kiln_oauth_token_expiry', String(oauthTokenExpiry));

      try {
        setAuthButtonBusy(true, 'กำลังโหลดข้อมูลบัญชีและ Google Drive...');
        const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${oauthAccessToken}` }
        });
        if (!userRes.ok) throw new Error('ไม่สามารถดึงข้อมูลบัญชี Google ได้');
        const profile = await userRes.json();
        await finishGoogleSignIn(profile);
      } catch (err) {
        setAuthButtonBusy(false, 'Continue with Google');
        if (errEl) errEl.textContent = err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ Google';
      }
    },
    error_callback: (err) => {
      setAuthButtonBusy(false, 'Continue with Google');
      if (err && err.type === 'popup_closed') {
        if (errEl) errEl.textContent = 'ยกเลิกการเลือกบัญชี Google';
      } else {
        if (errEl) errEl.textContent = 'ไม่สามารถเปิดหน้าต่าง Google Sign-In ได้ (ตรวจสอบ Popup Blocker หรือ Authorized Origins)';
      }
    }
  });

  tokenClient.requestAccessToken({
    prompt: forceAccountSelect ? 'select_account' : (oauthAccessToken ? '' : 'select_account')
  });
}

async function finishGoogleSignIn(profile) {
  const email = (profile.email || '').trim().toLowerCase();
  const googleName = (profile.name || email.split('@')[0] || 'User').trim();
  const picture = profile.picture || '';

  // Save active Google identity
  localStorage.setItem(STORAGE_ACTIVE_USER_KEY, JSON.stringify({ email, name: googleName, picture }));

  // Load any local cached data for this real email first
  const cachedRaw = localStorage.getItem(userStorageKey(email));
  let baseState = cachedRaw ? JSON.parse(cachedRaw) : createEmptyUserState({ email, name: googleName, picture });
  baseState.signedIn = true;
  baseState.gmail = email;
  baseState.picture = picture || baseState.picture || '';
  if (!baseState.name) baseState.name = googleName;

  state = baseState;
  driveRootFolderId = null;
  driveDataFileId = null;

  // Pull & merge real data from Google Drive
  await syncNowWithGoogleDrive(false);

  setAuthButtonBusy(false, 'Continue with Google');
  selectedYmd = getTodayYmd();
  renderAll();

  if (!state.configured) {
    switchView('profile');
  } else {
    switchView('ledger');
  }
}

function signOutGoogle() {
  if (oauthAccessToken && window.google && window.google.accounts && window.google.accounts.oauth2) {
    try { window.google.accounts.oauth2.revoke(oauthAccessToken, () => {}); } catch (_) {}
  }
  oauthAccessToken = '';
  oauthTokenExpiry = 0;
  driveRootFolderId = null;
  driveDataFileId = null;
  driveSyncStatus = 'disconnected';
  sessionStorage.removeItem('kiln_oauth_access_token');
  sessionStorage.removeItem('kiln_oauth_token_expiry');
  sessionStorage.setItem('kiln_signed_out_manual', '1');
  localStorage.removeItem(STORAGE_ACTIVE_USER_KEY);

  state = createEmptyUserState();
  setAuthButtonBusy(false, 'Continue with Google');
  updateOAuthSetupVisibility();
  renderAll();
}

// ============================================================================
// 5. GOOGLE DRIVE API V3 SYNC & REAL PHOTO UPLOAD
// ============================================================================
function updateSyncBadgeUI() {
  const el = document.getElementById('drive-sync-badge');
  if (!el) return;
  el.classList.remove('synced', 'warn');

  if (!state.signedIn) {
    el.textContent = 'Drive';
    updateCommitPhotoBtnLabel();
    return;
  }
  if (state.isInternalTest && !hasValidDriveToken()) {
    el.textContent = 'Internal Test';
    updateCommitPhotoBtnLabel();
    return;
  }
  if (driveSyncStatus === 'syncing') {
    el.textContent = 'Syncing...';
  } else if (driveSyncStatus === 'synced' && hasValidDriveToken()) {
    el.textContent = 'Drive ✓';
    el.classList.add('synced');
  } else if (!hasValidDriveToken()) {
    el.textContent = hasConnectedDriveBefore() ? 'Reconnect Drive' : 'Connect Drive';
    el.classList.add('warn');
  } else if (driveSyncStatus === 'error') {
    el.textContent = 'Sync Error';
    el.classList.add('warn');
  } else {
    el.textContent = 'Drive Ready';
  }
  updateCommitPhotoBtnLabel();
}

function handleSyncBadgeClick() {
  if (state.isInternalTest && !getGoogleClientId()) {
    return;
  }
  if (!hasValidDriveToken()) {
    startGoogleSignIn(false);
  } else {
    syncNowWithGoogleDrive(true);
  }
}

async function driveFetch(url, options = {}) {
  if (!hasValidDriveToken()) {
    throw new Error('Google Drive session expired');
  }
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${oauthAccessToken}`);
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    oauthAccessToken = '';
    oauthTokenExpiry = 0;
    sessionStorage.removeItem('kiln_oauth_access_token');
    sessionStorage.removeItem('kiln_oauth_token_expiry');
    driveSyncStatus = 'disconnected';
    updateSyncBadgeUI();
    throw new Error('Token expired');
  }
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Drive API ${res.status}: ${txt.slice(0, 140)}`);
  }
  return res;
}

function escapeDriveQuery(val) {
  return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function driveFindOrCreateFolder(folderName, parentId = null) {
  let q = `name='${escapeDriveQuery(folderName)}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  if (parentId) q += ` and '${parentId}' in parents`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1`;
  const searchRes = await driveFetch(searchUrl);
  const searchJson = await searchRes.json();
  if (searchJson.files && searchJson.files.length > 0) {
    return searchJson.files[0].id;
  }

  const meta = {
    name: folderName,
    mimeType: 'application/vnd.google-apps.folder'
  };
  if (parentId) meta.parents = [parentId];

  const createRes = await driveFetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(meta)
  });
  const created = await createRes.json();
  return created.id;
}

async function ensureDriveRootFolder() {
  if (driveRootFolderId) return driveRootFolderId;
  driveRootFolderId = await driveFindOrCreateFolder(getDriveRootFolderName(), null);
  return driveRootFolderId;
}

async function driveFindDataFile(rootId) {
  if (driveDataFileId) return driveDataFileId;
  const q = `name='${escapeDriveQuery(DRIVE_DATA_FILENAME)}' and '${rootId}' in parents and trashed=false`;
  const res = await driveFetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,modifiedTime)&pageSize=1`);
  const json = await res.json();
  if (json.files && json.files.length > 0) {
    driveDataFileId = json.files[0].id;
    return driveDataFileId;
  }
  return null;
}

async function driveWriteDataJson(dataObj) {
  const rootId = await ensureDriveRootFolder();
  const existingId = await driveFindDataFile(rootId);
  const jsonStr = JSON.stringify(dataObj, null, 2);

  if (existingId) {
    await driveFetch(`https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=media`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: jsonStr
    });
    return existingId;
  }

  const boundary = 'kiln_json_' + Date.now();
  const metadata = JSON.stringify({
    name: DRIVE_DATA_FILENAME,
    mimeType: 'application/json',
    parents: [rootId]
  });
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${jsonStr}\r\n` +
    `--${boundary}--`;

  const createRes = await driveFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body
  });
  const created = await createRes.json();
  driveDataFileId = created.id;
  return driveDataFileId;
}

async function syncNowWithGoogleDrive(pushFirst = false) {
  if (!state.signedIn || !hasValidDriveToken()) {
    updateSyncBadgeUI();
    return;
  }

  driveSyncStatus = 'syncing';
  updateSyncBadgeUI();

  try {
    const rootId = await ensureDriveRootFolder();
    const fileId = await driveFindDataFile(rootId);

    if (fileId && !pushFirst) {
      const res = await driveFetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`);
      const remoteData = await res.json();
      if (remoteData && remoteData.gmail === state.gmail) {
        const remoteTs = Number(remoteData.updatedAt) || 0;
        const localTs = Number(state.updatedAt) || 0;
        if (remoteTs >= localTs) {
          state = {
            ...createEmptyUserState({ email: state.gmail, name: state.name, picture: state.picture }),
            ...remoteData,
            signedIn: true,
            gmail: state.gmail,
            picture: state.picture || remoteData.picture || ''
          };
          localStorage.setItem(userStorageKey(state.gmail), JSON.stringify(state));
        } else {
          await driveWriteDataJson(state);
        }
      }
    } else {
      await driveWriteDataJson(state);
    }

    driveSyncStatus = 'synced';
    state.driveConnectedBefore = true;
    if (state.gmail) {
      localStorage.setItem(userStorageKey(state.gmail), JSON.stringify(state));
    }
    updateSyncBadgeUI();
    renderAll();
  } catch (err) {
    console.warn('Drive sync warning:', err);
    driveSyncStatus = hasValidDriveToken() ? 'error' : 'disconnected';
    updateSyncBadgeUI();
  }
}

function scheduleDriveSync() {
  if (!state.signedIn || !hasValidDriveToken()) {
    updateSyncBadgeUI();
    return;
  }
  clearTimeout(driveSyncTimer);
  driveSyncTimer = setTimeout(() => {
    syncNowWithGoogleDrive(true);
  }, 1200);
}

function dataUrlToBlob(dataUrl) {
  const parts = dataUrl.split(',');
  const mime = (parts[0].match(/:(.*?);/) || [])[1] || 'image/jpeg';
  const binary = atob(parts[1]);
  const arr = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) arr[i] = binary.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

async function uploadFoodPhotoToGoogleDrive(dataUrl, fileName, ymd, description) {
  const rootId = await ensureDriveRootFolder();
  const photosId = await driveFindOrCreateFolder('Photos', rootId);
  const ymId = await driveFindOrCreateFolder(ymd.slice(0, 7), photosId);
  const dayId = await driveFindOrCreateFolder(ymd, ymId);

  const imgBlob = dataUrlToBlob(dataUrl);
  const boundary = 'kiln_img_' + Date.now();
  const metadata = JSON.stringify({
    name: fileName,
    mimeType: 'image/jpeg',
    parents: [dayId],
    description
  });

  const multipartBody = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
    `--${boundary}\r\nContent-Type: image/jpeg\r\n\r\n`,
    imgBlob,
    `\r\n--${boundary}--`
  ]);

  const res = await driveFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: multipartBody
  });
  return res.json();
}

// ============================================================================
// 6. SAVE STATE & THEME / VIEWPORT CONTROLS
// ============================================================================
function saveState() {
  if (!state.signedIn || !state.gmail) return;
  state.updatedAt = Date.now();
  recalculateTotalsForDay(selectedYmd);
  localStorage.setItem(userStorageKey(state.gmail), JSON.stringify(state));
  scheduleDriveSync();
}

let themeMode = localStorage.getItem('kiln_theme_mode') || 'adaptive';

function applyTheme() {
  const hour = new Date().getHours();
  const isNight = hour >= 18 || hour < 6;
  const effective = themeMode === 'adaptive' ? (isNight ? 'dark' : 'light') : themeMode;
  document.documentElement.classList.toggle('dark-theme', effective === 'dark');

  ['light', 'dark', 'adaptive'].forEach((m) => {
    const el = document.getElementById('chip-' + m);
    if (el) el.classList.toggle('active', themeMode === m);
  });
  const st = document.getElementById('theme-status-text');
  if (st) st.textContent = themeMode === 'adaptive' ? `Auto (${effective})` : themeMode.toUpperCase();
}

function setThemeMode(mode) {
  themeMode = mode;
  localStorage.setItem('kiln_theme_mode', mode);
  applyTheme();
}

const hamBtn = document.getElementById('hamburger-btn');
const hamPop = document.getElementById('hamburger-popover');
hamBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  hamPop.classList.toggle('open');
});
function closeHamburger() {
  hamPop.classList.remove('open');
}
document.addEventListener('click', (e) => {
  if (!hamPop.contains(e.target) && e.target !== hamBtn) {
    closeHamburger();
  }
});

function setViewportDevice(device) {
  const frame = document.getElementById('phone-frame');
  document.getElementById('btn-frame-iphone').classList.toggle('active', device === 'iphone');
  document.getElementById('btn-frame-s24u').classList.toggle('active', device === 's24u');
  frame.classList.toggle('s24-ultra', device === 's24u');
}

function setFrameZoom(scale) {
  document.getElementById('phone-frame').style.transform = `scale(${scale})`;
}

// ============================================================================
// 7. VIEW RENDERING
// ============================================================================
function checkGoogleAuthOverlay() {
  const overlay = document.getElementById('auth-overlay');
  overlay.classList.toggle('hidden', !!state.signedIn);
  if (!state.signedIn) {
    updateOAuthSetupVisibility();
  }
}

function switchView(view) {
  currentView = view;
  ['ledger', 'training', 'calendar', 'profile'].forEach((v) => {
    document.getElementById('view-' + v).classList.toggle('hidden', v !== view);
    const nav = document.getElementById('nav-' + v);
    if (nav) nav.classList.toggle('active', v === view);
  });
  updateHeaderTitles();
}

function updateHeaderTitles() {
  const titles = {
    ledger: 'Daily Ledger',
    training: 'Condo Training',
    calendar: 'Monthly Calendar',
    profile: 'Body & Targets'
  };
  document.getElementById('header-eyebrow').textContent = formatEyebrowDate(selectedYmd);
  const jumpBtn = document.getElementById('today-jump-btn');
  if (jumpBtn) jumpBtn.classList.toggle('visible', selectedYmd !== getTodayYmd());
  document.getElementById('header-title').textContent = state.name
    ? `${titles[currentView]} · ${state.name}`
    : titles[currentView];
}

function setLogFilter(filter) {
  currentLogFilter = filter;
  document.querySelectorAll('.filter-tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.filter === filter);
  });
  renderChronologicalLog();
}

function deleteEntryById(entryId) {
  state.calendarEntries = (state.calendarEntries || []).filter((e) => e.id !== entryId);
  saveState();
  renderAll();
}

function renderChronologicalLog() {
  const container = document.getElementById('log-container');
  const todayEntries = (state.calendarEntries || []).filter((e) => e.ymd === selectedYmd);

  const groups = [
    { key: 'morning', title: 'Morning Intake', category: 'nutrition', items: [] },
    { key: 'midday', title: 'Midday Meal', category: 'nutrition', items: [] },
    { key: 'training', title: 'Condo Gym & Realfit Watch', category: 'training', items: [] },
    { key: 'evening', title: 'Evening & Logged Meals', category: 'nutrition', items: [] }
  ];

  todayEntries.forEach((item) => {
    if (item.category === 'training') {
      groups[2].items.push(item);
    } else if (item.period === 'morning') {
      groups[0].items.push(item);
    } else if (item.period === 'midday') {
      groups[1].items.push(item);
    } else {
      groups[3].items.push(item);
    }
  });

  const visibleGroups = groups.filter((g) => {
    if (currentLogFilter !== 'all' && g.category !== currentLogFilter) return false;
    return g.items.length > 0;
  });

  if (visibleGroups.length === 0) {
    container.innerHTML = `<div style="padding:20px;text-align:center;font-size:12px;color:var(--text-secondary);">ยังไม่มีรายการบันทึกสำหรับวันที่เลือก กดปุ่ม + ด้านล่างเพื่อเพิ่มมื้ออาหารหรือถ่ายรูปลง Google Drive</div>`;
    return;
  }

  container.innerHTML = visibleGroups.map((g) => {
    const totalKcal = g.items.reduce((acc, it) => acc + (Number(it.kcal) || 0), 0);
    const isTrain = g.category === 'training';
    const firstTime = g.items[0]?.time || '';
    return `
      <div class="log-group" data-category="${g.category}">
        <div class="log-group-header">
          <div class="log-group-title">
            <span>${g.title}</span>
            <span class="time-badge mono">${escapeHtml(firstTime)}</span>
          </div>
          <span class="log-group-total mono" style="${isTrain ? 'color:var(--accent-forest);' : ''}">${isTrain && totalKcal > 0 ? '-' : ''}${totalKcal} kcal</span>
        </div>
        ${g.items.map((it) => `
          <div class="log-item ${isTrain ? 'workout-row' : ''}">
            <div class="item-info">
              <span class="item-name">
                ${isTrain ? '<span class="workout-tag"></span>' : ''}${escapeHtml(it.title)}
                ${it.aiVerified ? '<span class="ai-badge mono">AI ✓</span>' : ''}
                ${it.driveWebViewLink ? `<a href="${escapeHtml(it.driveWebViewLink)}" target="_blank" rel="noopener" class="drive-link-tag mono">Photo ↗</a>` : ''}
              </span>
              <span class="item-meta mono">${escapeHtml(it.time)} · ${escapeHtml(it.meta)}</span>
            </div>
            <div class="item-right">
              <span class="item-kcal mono" style="${isTrain ? 'color:var(--accent-forest);' : ''}">${isTrain && (Number(it.kcal) || 0) > 0 ? '-' : ''}${Number(it.kcal) || 0}</span>
              <button type="button" class="del-entry-btn" title="Delete entry" onclick="deleteEntryById('${escapeHtml(it.id)}')">×</button>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }).join('');
}

function renderAvatar(el) {
  if (!el) return;
  if (state.picture) {
    el.innerHTML = `<img src="${escapeHtml(state.picture)}" alt="Avatar" referrerpolicy="no-referrer" />`;
  } else {
    el.textContent = (state.name || state.gmail || 'G')[0].toUpperCase();
  }
}

function renderAll() {
  selectedYmd = clampYmdToToday(selectedYmd);
  applyTheme();
  checkGoogleAuthOverlay();
  updateSyncBadgeUI();
  updateHeaderTitles();
  recalculateTotalsForDay(selectedYmd);

  // User info in top-right menu & labels
  document.getElementById('menu-user-name').textContent = state.name || '-';
  document.getElementById('menu-user-email').textContent = state.gmail || '-';
  renderAvatar(document.getElementById('menu-user-avatar'));
  document.getElementById('cal-gmail-label').textContent = state.gmail || '-';

  const drivePathPreview = `/${getDriveRootFolderName()}/Photos/${selectedYmd.slice(0, 7)}/${selectedYmd}/`;
  document.getElementById('drive-folder-hint').textContent = drivePathPreview;

  // Real current week strip (interactive — click any day up to today)
  const todayYmd = getTodayYmd();
  const weekDates = getWeekDatesContaining(selectedYmd);
  const nextWeekBtn = document.getElementById('week-next-btn');
  if (nextWeekBtn) {
    nextWeekBtn.disabled = weekDates.some((d) => d.ymd >= todayYmd);
  }
  const ws = document.getElementById('week-strip');
  ws.innerHTML = weekDates.map((d) => {
    const isGym = (state.gymDays || []).includes(d.id);
    const isActive = d.ymd === selectedYmd;
    const isToday = d.ymd === todayYmd;
    const isFuture = d.ymd > todayYmd;
    const hasLog = (state.calendarEntries || []).some((e) => e.ymd === d.ymd);
    return `
      <button type="button" class="day-pill ${isActive ? 'active' : ''} ${isToday ? 'is-today' : ''} ${isFuture ? 'future' : ''} ${isGym || hasLog ? '' : 'empty'}" ${isFuture ? 'disabled' : `onclick="selectDayYmd('${d.ymd}')"`}>
        <span class="dow">${d.dow}</span>
        <span class="dom mono">${d.dom}</span>
        <span class="dot"></span>
      </button>
    `;
  }).join('');

  // Energy Balance Card
  const remaining = state.budgetKcal - dayTotals.intakeKcal + dayTotals.burnedKcal;
  document.getElementById('remaining-kcal').textContent = remaining.toLocaleString();
  document.getElementById('intake-kcal').textContent = dayTotals.intakeKcal.toLocaleString();
  document.getElementById('burned-kcal').textContent = dayTotals.burnedKcal > 0 ? '-' + dayTotals.burnedKcal.toLocaleString() : '0';
  document.getElementById('budget-kcal').textContent = state.budgetKcal.toLocaleString();

  const statusTag = document.getElementById('ledger-status-tag');
  if (dayTotals.intakeKcal === 0 && dayTotals.burnedKcal === 0) {
    statusTag.textContent = 'Ready';
  } else if (remaining < 0) {
    statusTag.textContent = 'Over Budget';
  } else {
    statusTag.textContent = 'On Target';
  }

  const pct = Math.min(100, Math.max(0, Math.round(((dayTotals.intakeKcal - dayTotals.burnedKcal) / Math.max(1, state.budgetKcal)) * 100)));
  document.getElementById('energy-bar').style.width = pct + '%';

  document.getElementById('pro-eaten').textContent = dayTotals.proEaten;
  document.getElementById('pro-target').textContent = ` / ${state.proTarget}g`;
  document.getElementById('pro-bar').style.width = Math.min(100, Math.round((dayTotals.proEaten / Math.max(1, state.proTarget)) * 100)) + '%';

  document.getElementById('carb-eaten').textContent = dayTotals.carbEaten;
  document.getElementById('carb-target').textContent = ` / ${state.carbTarget}g`;
  document.getElementById('carb-bar').style.width = Math.min(100, Math.round((dayTotals.carbEaten / Math.max(1, state.carbTarget)) * 100)) + '%';

  document.getElementById('fat-eaten').textContent = dayTotals.fatEaten;
  document.getElementById('fat-target').textContent = ` / ${state.fatTarget}g`;
  document.getElementById('fat-bar').style.width = Math.min(100, Math.round((dayTotals.fatEaten / Math.max(1, state.fatTarget)) * 100)) + '%';

  // Hydration Pips (per selected date)
  const waterVal = getWaterForDay(selectedYmd);
  document.getElementById('water-val').textContent = waterVal.toFixed(2);
  const activePips = Math.round(waterVal / 0.25);
  document.querySelectorAll('.water-pip').forEach((pip, idx) => {
    pip.classList.toggle('filled', idx < activePips);
  });

  // Realfit HR & Focus
  const dayId = getDayIdFromYmd(selectedYmd);
  const isGymDay = (state.gymDays || []).includes(dayId);
  document.getElementById('today-focus-label').textContent = dayTotals.burnedKcal > 0
    ? 'Workout Done'
    : (isGymDay ? 'Condo Gym' : 'Active Rest');
  document.getElementById('realfit-zone-label').textContent = `${state.hrZone} bpm`;
  document.getElementById('realfit-burn-sub').textContent = dayTotals.burnedKcal > 0
    ? `Zone 2 · -${dayTotals.burnedKcal.toLocaleString()} kcal`
    : 'Zone 2 · 0 kcal';
  document.getElementById('train-hr-pill').textContent = `Realfit Zone 2: ${state.hrZone} bpm`;

  renderChronologicalLog();

  // Training Checklist (per selected date & specific workout split)
  const selectedDayPlan = getWorkoutPlanForDayId(dayId, state.gender, state.gymDays);
  const selDtForTrain = parseYmd(selectedYmd);
  const trainLabelEl = document.getElementById('train-session-label');
  if (trainLabelEl) {
    const prefix = selectedYmd === todayYmd ? 'Today' : `${DAY_FULL[selDtForTrain.getDay()]}`;
    trainLabelEl.textContent = `${prefix} · ${selectedDayPlan.title}`;
  }

  const checklist = getChecklistForDay(selectedYmd);
  const clEl = document.getElementById('training-checklist');
  clEl.innerHTML = checklist.map((item, idx) => `
    <label style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border:1px solid var(--border-hairline);border-radius:var(--radius-sm);background:var(--bg-app);cursor:pointer;">
      <div style="display:flex;align-items:center;gap:10px;">
        <input type="checkbox" ${item.done ? 'checked' : ''} onchange="toggleCheck(${idx})" style="accent-color:var(--accent-forest);width:15px;height:15px;" />
        <div>
          <div style="font-size:13px;font-weight:500;${item.done ? 'text-decoration:line-through;color:var(--text-muted);' : ''}">${escapeHtml(item.name)}</div>
          <div class="mono" style="font-size:11px;color:var(--text-secondary);">${escapeHtml(item.meta)}</div>
        </div>
      </div>
    </label>
  `).join('');

  // Weekly Condo Schedule (clickable to jump to that day in the current week)
  const rot = WORKOUT_TEMPLATES[state.gender] || WORKOUT_TEMPLATES.male;
  let rotIdx = 0;
  document.getElementById('weekly-plan-label').textContent = `Weekly Schedule (${(state.gymDays || []).length} Gym Days)`;
  document.getElementById('weekly-plan-container').innerHTML = weekDates.map((d) => {
    const isGym = (state.gymDays || []).includes(d.id);
    const isSelectedRow = d.ymd === selectedYmd;
    const isFuture = d.ymd > todayYmd;
    const highlightStyle = isSelectedRow ? 'border-color:var(--accent-forest);box-shadow:inset 2px 0 0 var(--accent-forest);' : '';
    const clickAttr = isFuture ? '' : `onclick="selectDayYmd('${d.ymd}')"`;
    const cursorStyle = isFuture ? 'cursor:default;opacity:0.55;' : 'cursor:pointer;';
    if (isGym) {
      const w = rot[rotIdx % rot.length];
      rotIdx++;
      return `
        <div ${clickAttr} style="padding:12px;border:1px solid var(--border-hairline);border-radius:var(--radius-sm);background:var(--bg-app);${cursorStyle}${highlightStyle}">
          <div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:500;">
            <span>${d.full} (${d.dom}) · ${w.title}</span>
            <span class="mono" style="font-size:11px;color:var(--accent-forest);">${w.sets}</span>
          </div>
          <div style="font-size:11.5px;color:var(--text-secondary);margin-top:4px;">${w.desc}</div>
        </div>
      `;
    }
    return `
      <div ${clickAttr} style="padding:10px 12px;border:1px solid var(--border-hairline);border-radius:var(--radius-sm);opacity:${isFuture ? '0.45' : (isSelectedRow ? '1' : '0.68')};cursor:${isFuture ? 'default' : 'pointer'};${highlightStyle}">
        <div style="display:flex;justify-content:space-between;font-size:12px;">
          <span>${d.full} (${d.dom}) · Active Recovery</span>
          <span class="mono" style="font-size:11px;color:var(--text-muted);">8,000 steps</span>
        </div>
      </div>
    `;
  }).join('');

  // Real Monthly Calendar
  document.getElementById('cal-month-label').textContent = `${MONTH_SHORT[calViewMonth]} ${calViewYear}`;
  const firstOfMonth = new Date(calViewYear, calViewMonth, 1);
  const daysInMonth = new Date(calViewYear, calViewMonth + 1, 0).getDate();
  const startOffset = (firstOfMonth.getDay() + 6) % 7; // Mon=0..Sun=6

  let calHtml = '';
  for (let i = 0; i < startOffset; i++) {
    calHtml += `<div></div>`;
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const curYmd = formatYmd(new Date(calViewYear, calViewMonth, day));
    const wdId = getDayIdFromYmd(curYmd);
    const isGym = (state.gymDays || []).includes(wdId);
    const isFuture = curYmd > todayYmd;
    const hasLog = (state.calendarEntries || []).some((e) => e.ymd === curYmd);
    calHtml += `
      <div class="cal-cell ${curYmd === selectedYmd ? 'active' : ''} ${isFuture ? 'future' : ''}" ${isFuture ? '' : `onclick="selectCalDayYmd('${curYmd}')"`}>
        <span>${day}</span>
        <div class="cal-dots">
          ${hasLog ? '<span style="width:4px;height:4px;border-radius:50%;background:var(--accent-forest);"></span>' : ''}
          ${isGym ? '<span style="width:4px;height:4px;border-radius:50%;background:var(--accent-ochre);"></span>' : ''}
        </div>
      </div>
    `;
  }
  document.getElementById('cal-month-grid').innerHTML = calHtml;

  const selDt = parseYmd(selectedYmd);
  document.getElementById('cal-selected-title').textContent = `${selDt.getDate()} ${MONTH_SHORT[selDt.getMonth()]} ${selDt.getFullYear()} · Logged Entries`;
  const dayEntries = (state.calendarEntries || []).filter((e) => e.ymd === selectedYmd);
  const calBox = document.getElementById('cal-day-entries');
  if (dayEntries.length === 0) {
    calBox.innerHTML = `<div style="font-size:12px;color:var(--text-secondary);">ยังไม่มีรายการบันทึกในวันนี้</div>`;
  } else {
    calBox.innerHTML = dayEntries.map((e) => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border:1px solid var(--border-hairline);border-radius:var(--radius-sm);background:var(--bg-app);">
        <div>
          <div style="font-size:13px;font-weight:500;">${escapeHtml(e.title)}</div>
          <div class="mono" style="font-size:11px;color:var(--text-secondary);">${escapeHtml(e.time)} · ${escapeHtml(e.meta)}</div>
        </div>
        <span class="mono" style="font-size:13px;font-weight:500;${e.category === 'training' ? 'color:var(--accent-forest);' : ''}">${e.category === 'training' ? '-' : ''}${Number(e.kcal) || 0} kcal</span>
      </div>
    `).join('');
  }

  // Profile Inputs
  document.getElementById('prof-name').value = state.name || '';
  document.getElementById('prof-gmail').value = state.gmail || '';
  document.getElementById('prof-age').value = state.age;
  document.getElementById('prof-weight').value = state.weight;
  document.getElementById('prof-height').value = state.height;
  document.getElementById('prof-goal').value = state.goalOffset;
  document.getElementById('gender-btn-male').classList.toggle('selected', state.gender === 'male');
  document.getElementById('gender-btn-female').classList.toggle('selected', state.gender === 'female');

  document.getElementById('prof-days-count').textContent = `${(state.gymDays || []).length} days/wk`;
  document.getElementById('prof-days-grid').innerHTML = WEEK_DAYS.map((d) => {
    const sel = (state.gymDays || []).includes(d.id);
    return `
      <button type="button" class="day-toggle-btn ${sel ? 'selected' : ''}" onclick="toggleGymDay('${d.id}')">
        <span>${d.th}</span>
        <span style="font-size:9px;opacity:0.75;">${sel ? 'Gym' : 'Rest'}</span>
      </button>
    `;
  }).join('');

  document.getElementById('calc-bmr').textContent = state.bmr.toLocaleString();
  document.getElementById('calc-tdee').textContent = state.tdee.toLocaleString();
  document.getElementById('calc-budget').textContent = state.budgetKcal.toLocaleString();
  document.getElementById('calc-hr').textContent = state.hrZone;

  renderAiSettingsUI();
}

// ============================================================================
// 8. INTERACTIONS (Days, Water, Checklist, Profile)
// ============================================================================
function selectDayYmd(ymd) {
  const clamped = clampYmdToToday(ymd);
  selectedYmd = clamped;
  const dt = parseYmd(clamped);
  calViewYear = dt.getFullYear();
  calViewMonth = dt.getMonth();
  renderAll();
}

function shiftSelectedWeek(deltaDays) {
  const todayYmd = getTodayYmd();
  if (deltaDays > 0) {
    const weekDates = getWeekDatesContaining(selectedYmd);
    if (weekDates.some((d) => d.ymd >= todayYmd)) return;
  }
  const dt = parseYmd(selectedYmd);
  dt.setDate(dt.getDate() + deltaDays);
  selectDayYmd(clampYmdToToday(formatYmd(dt)));
}

function jumpToToday() {
  selectDayYmd(getTodayYmd());
}

function selectCalDayYmd(ymd) {
  if (!ymd || ymd > getTodayYmd()) return;
  selectedYmd = clampYmdToToday(ymd);
  renderAll();
}

function changeCalMonth(delta) {
  calViewMonth += delta;
  if (calViewMonth < 0) {
    calViewMonth = 11;
    calViewYear -= 1;
  } else if (calViewMonth > 11) {
    calViewMonth = 0;
    calViewYear += 1;
  }
  renderAll();
}

function toggleCheck(idx) {
  const list = getChecklistForDay(selectedYmd);
  if (list[idx]) {
    list[idx].done = !list[idx].done;
    saveState();
    renderAll();
  }
}

function selectGender(g) {
  state.gender = g;
  // Reset selected day's checklist template if none completed yet
  const curList = getChecklistForDay(selectedYmd);
  if (curList.every((item) => !item.done)) {
    state.dailyChecklist[selectedYmd] = defaultChecklistForYmd(selectedYmd);
  }
  renderAll();
}

function toggleGymDay(id) {
  const idx = state.gymDays.indexOf(id);
  if (idx >= 0) {
    if (state.gymDays.length > 1) state.gymDays.splice(idx, 1);
  } else {
    state.gymDays.push(id);
  }
  renderAll();
}

function saveProfileSettings() {
  state.name = document.getElementById('prof-name').value.trim() || state.name;
  state.age = Number(document.getElementById('prof-age').value) || 30;
  state.weight = Number(document.getElementById('prof-weight').value) || 70;
  state.height = Number(document.getElementById('prof-height').value) || 172;
  state.goalOffset = Number(document.getElementById('prof-goal').value) || 0;

  const isMale = state.gender === 'male';
  const bmr = isMale
    ? Math.round(10 * state.weight + 6.25 * state.height - 5 * state.age + 5)
    : Math.round(10 * state.weight + 6.25 * state.height - 5 * state.age - 161);

  const multMap = { 1: 1.2, 2: 1.3, 3: 1.375, 4: 1.45, 5: 1.52, 6: 1.6, 7: 1.65 };
  const mult = multMap[state.gymDays.length] || 1.45;
  const tdee = Math.round(bmr * mult);
  const budget = Math.max(1200, tdee + state.goalOffset);

  state.bmr = bmr;
  state.tdee = tdee;
  state.budgetKcal = budget;
  state.proTarget = Math.round(state.weight * (isMale ? 2.0 : 1.8));
  state.fatTarget = Math.round((budget * 0.25) / 9);
  state.carbTarget = Math.max(50, Math.round((budget - (state.proTarget * 4 + state.fatTarget * 9)) / 4));

  const maxHr = 220 - state.age;
  state.hrZone = `${Math.round(maxHr * 0.6)}–${Math.round(maxHr * 0.7)}`;
  state.configured = true;

  saveState();
  renderAll();
  switchView('ledger');
}

document.getElementById('add-water-btn').addEventListener('click', () => {
  if (!state.dailyWater) state.dailyWater = {};
  const cur = getWaterForDay(selectedYmd);
  state.dailyWater[selectedYmd] = cur >= 2.5 ? 0 : +(cur + 0.25).toFixed(2);
  saveState();
  renderAll();
});

// ============================================================================
// 9. FREE VISION AI FOOD SCANNER (ANTI-CHEAT, ZERO DROPDOWN) & BOTTOM SHEET
// ============================================================================
const backdrop = document.getElementById('sheet-backdrop');
const openBtn = document.getElementById('open-sheet-btn');
const closeBtn = document.getElementById('close-sheet-btn');
let entryType = 'photo';
let aiVerifiedResult = null;

function getAiConfig() {
  const configProxy = (window.KILN_CONFIG && window.KILN_CONFIG.AI_PROXY_URL || '').trim();
  const savedProvider = localStorage.getItem(STORAGE_AI_PROVIDER_KEY) || (configProxy ? 'proxy' : 'gemini');
  const savedSecret = (localStorage.getItem(STORAGE_AI_SECRET_KEY) || '').trim();

  if (savedProvider === 'proxy') {
    const proxyUrl = savedSecret || configProxy;
    return { provider: 'proxy', secret: proxyUrl, configured: Boolean(proxyUrl) };
  }
  if (savedSecret) {
    return { provider: savedProvider, secret: savedSecret, configured: true };
  }
  if (configProxy) {
    return { provider: 'proxy', secret: configProxy, configured: true };
  }
  return { provider: savedProvider, secret: '', configured: false };
}

function updateAiProviderHints(provider) {
  const label = document.getElementById('ai-key-label');
  const input = document.getElementById('ai-key-input');
  const help = document.getElementById('ai-key-help');
  if (!label || !input || !help) return;

  if (provider === 'groq') {
    label.textContent = 'Groq Free API Key (เก็บไว้เฉพาะในเครื่องนี้)';
    input.type = 'password';
    input.placeholder = 'gsk_...';
    help.innerHTML = 'รับ Key ฟรี 0 บาท ไม่ต้องผูกบัตรที่ <a href="https://console.groq.com/keys" target="_blank" rel="noopener" style="color:var(--accent-forest);">console.groq.com/keys</a>';
  } else if (provider === 'proxy') {
    label.textContent = 'Cloudflare Worker Proxy URL';
    input.type = 'text';
    input.placeholder = 'https://kiln-ai.yourname.workers.dev';
    help.innerHTML = 'ใช้ไฟล์ <span class="mono">cloudflare-ai-proxy.js</span> deploy ฟรีบน Cloudflare Workers (ซ่อน API Key ปลอดภัย 100%)';
  } else {
    label.textContent = 'Google AI Studio Free API Key (เก็บไว้เฉพาะในเครื่องนี้)';
    input.type = 'password';
    input.placeholder = 'AIza...';
    help.innerHTML = 'รับ Key ฟรี 0 บาท ไม่ต้องผูกบัตรที่ <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener" style="color:var(--accent-forest);">aistudio.google.com/apikey</a>';
  }
}

function renderAiSettingsUI() {
  const cfg = getAiConfig();
  const sel = document.getElementById('ai-provider-select');
  const input = document.getElementById('ai-key-input');
  const badge = document.getElementById('ai-config-badge');
  const sheetHint = document.getElementById('sheet-ai-setup-hint');

  if (sel) sel.value = cfg.provider;
  updateAiProviderHints(cfg.provider);
  if (input && !input.matches(':focus')) {
    input.value = localStorage.getItem(STORAGE_AI_SECRET_KEY) || '';
  }
  if (badge) {
    badge.textContent = cfg.configured ? `${cfg.provider.toUpperCase()} Ready` : 'Not Set';
  }
  if (sheetHint) {
    sheetHint.classList.toggle('hidden', cfg.configured);
  }
}

function onAiProviderChanged() {
  const sel = document.getElementById('ai-provider-select');
  if (!sel) return;
  updateAiProviderHints(sel.value);
}

function saveAiScannerSettings() {
  const provider = document.getElementById('ai-provider-select').value;
  const secret = document.getElementById('ai-key-input').value.trim();
  const msg = document.getElementById('ai-settings-msg');

  if (!secret) {
    if (msg) {
      msg.style.color = 'var(--accent-clay)';
      msg.textContent = 'กรุณากรอก API Key หรือ Proxy URL ก่อนบันทึก';
    }
    return;
  }
  localStorage.setItem(STORAGE_AI_PROVIDER_KEY, provider);
  localStorage.setItem(STORAGE_AI_SECRET_KEY, secret);
  if (msg) {
    msg.style.color = 'var(--accent-forest)';
    msg.textContent = 'บันทึกการตั้งค่า AI แล้ว ✓ พร้อมสแกนรูปอาหารจริง';
  }
  renderAiSettingsUI();
}

function clearAiScannerSettings() {
  localStorage.removeItem(STORAGE_AI_PROVIDER_KEY);
  localStorage.removeItem(STORAGE_AI_SECRET_KEY);
  const input = document.getElementById('ai-key-input');
  if (input) input.value = '';
  const msg = document.getElementById('ai-settings-msg');
  if (msg) msg.textContent = 'ล้างค่า AI แล้ว';
  renderAiSettingsUI();
}

function saveQuickGeminiKeyFromSheet() {
  const input = document.getElementById('sheet-quick-ai-key');
  const key = (input ? input.value : '').trim();
  if (!key) return;
  const provider = key.startsWith('gsk_') ? 'groq' : (key.startsWith('http') ? 'proxy' : 'gemini');
  localStorage.setItem(STORAGE_AI_PROVIDER_KEY, provider);
  localStorage.setItem(STORAGE_AI_SECRET_KEY, key);
  if (input) input.value = '';
  renderAiSettingsUI();
  if (pendingPhotoDataUrl) {
    analyzeFoodPhotoWithAI(pendingPhotoDataUrl);
  }
}

function getCommitPhotoBtnLabel() {
  return hasValidDriveToken()
    ? 'ยืนยันผลจาก AI & อัปโหลดรูปลง Google Drive'
    : 'ยืนยันผลจาก AI & บันทึก';
}

function updateCommitPhotoBtnLabel() {
  const btn = document.getElementById('commit-photo-btn');
  if (btn && btn.dataset.uploading !== '1') {
    btn.textContent = getCommitPhotoBtnLabel();
  }
}

function resetAiResultCard(message) {
  aiVerifiedResult = null;
  const card = document.getElementById('server-result-card');
  const btn = document.getElementById('commit-photo-btn');
  if (card) card.classList.remove('verified', 'rejected');
  if (btn) btn.disabled = true;
  updateCommitPhotoBtnLabel();

  document.getElementById('srv-engine-tag').textContent = 'AI Anti-Cheat Scanner';
  document.getElementById('srv-kcal').textContent = '-';
  document.getElementById('srv-kcal').style.color = 'var(--accent-forest)';
  document.getElementById('srv-name').textContent = message || 'กรุณาถ่ายรูปอาหารจริงเพื่อให้ AI วิเคราะห์';
  document.getElementById('srv-macros').textContent = 'ระบบจะตรวจว่าเป็นอาหารจริงและคำนวณแคลอรี/โปรตีนให้อัตโนมัติ (ไม่สามารถเลือกเมนูเองได้)';
  document.getElementById('srv-advice').textContent = '';
}

function openSheetWithMode(mode) {
  const safeMode = mode === 'workout' ? 'workout' : 'photo';
  backdrop.classList.add('open');
  setSheetMode(safeMode);
  if (safeMode === 'photo') {
    renderAiSettingsUI();
    updateCommitPhotoBtnLabel();
    if (!pendingPhotoDataUrl) resetAiResultCard();
  }
}

openBtn.addEventListener('click', () => openSheetWithMode('photo'));
closeBtn.addEventListener('click', () => backdrop.classList.remove('open'));
backdrop.addEventListener('click', (e) => {
  if (e.target === backdrop) backdrop.classList.remove('open');
});

function setSheetMode(mode) {
  const safeMode = mode === 'workout' ? 'workout' : 'photo';
  entryType = safeMode;
  document.querySelectorAll('.type-option[data-type]').forEach((b) => {
    b.classList.toggle('selected', b.dataset.type === safeMode);
  });
  document.getElementById('sheet-photo-panel').style.display = safeMode === 'photo' ? 'flex' : 'none';
  document.getElementById('quick-log-form').style.display = safeMode === 'workout' ? 'flex' : 'none';
  if (safeMode === 'photo') updateCommitPhotoBtnLabel();
}

function compressImageFile(file, maxDim = 1024, quality = 0.8) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(e.target.result);
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function parseJsonFromAiText(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch (_) {
    throw new Error('บริการ AI ตอบกลับในรูปแบบที่ไม่ถูกต้อง กรุณาลองใหม่');
  }
}

async function parseJsonResponseSafe(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (_) {
    throw new Error(`บริการ AI ไม่ตอบสนอง (HTTP ${res.status}) กรุณาลองใหม่`);
  }
}

async function callVisionAi(dataUrl) {
  const cfg = getAiConfig();
  if (!cfg.configured) {
    throw new Error('กรุณาใส่ Free Gemini / Groq API Key ด้านบนก่อนเริ่มสแกน (ฟรี 0 บาท ไม่ต้องผูกบัตร)');
  }

  // 1. Cloudflare Worker Proxy
  if (cfg.provider === 'proxy') {
    const res = await fetch(cfg.secret, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: dataUrl })
    });
    const data = await parseJsonResponseSafe(res);
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `บริการ AI ไม่ตอบสนอง (HTTP ${res.status}) กรุณาลองใหม่`);
    }
    return { provider: data.provider || 'AI Proxy', parsed: data.result };
  }

  // 2. Direct Groq Free Tier (Llama 4 Scout Vision)
  if (cfg.provider === 'groq') {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${cfg.secret}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'meta-llama/llama-4-scout-17b-16e-instruct',
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: FOOD_AI_PROMPT },
            { type: 'image_url', image_url: { url: dataUrl } }
          ]
        }]
      })
    });
    const data = await parseJsonResponseSafe(res);
    if (!res.ok) {
      throw new Error(data?.error?.message || `บริการ AI ไม่ตอบสนอง (HTTP ${res.status}) กรุณาลองใหม่`);
    }
    const rawText = data?.choices?.[0]?.message?.content;
    return { provider: 'Groq Llama 4 Vision', parsed: parseJsonFromAiText(rawText) };
  }

  // 3. Direct Google AI Studio Free Tier (Gemini 2.5 Flash)
  const base64Data = dataUrl.split('base64,')[1];
  const mimeType = (dataUrl.match(/data:(.*?);/) || [])[1] || 'image/jpeg';
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(cfg.secret)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: FOOD_AI_PROMPT },
            { inline_data: { mime_type: mimeType, data: base64Data } }
          ]
        }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json'
        }
      })
    }
  );
  const data = await parseJsonResponseSafe(res);
  if (!res.ok) {
    throw new Error(data?.error?.message || `บริการ AI ไม่ตอบสนอง (HTTP ${res.status}) กรุณาลองใหม่`);
  }
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) throw new Error('AI ไม่สามารถอ่านรูปภาพนี้ได้ กรุณาลองถ่ายใหม่');
  return { provider: 'Gemini 2.5 Flash', parsed: parseJsonFromAiText(rawText) };
}

async function analyzeFoodPhotoWithAI(dataUrl) {
  aiVerifiedResult = null;
  const card = document.getElementById('server-result-card');
  const btn = document.getElementById('commit-photo-btn');
  const previewTitle = document.getElementById('photo-preview-title');

  if (card) card.classList.remove('verified', 'rejected');
  if (btn) btn.disabled = true;
  if (previewTitle) previewTitle.textContent = 'กำลังวิเคราะห์รูปอาหารด้วย AI...';

  document.getElementById('srv-engine-tag').textContent = 'Analyzing Photo...';
  document.getElementById('srv-kcal').textContent = '...';
  document.getElementById('srv-name').textContent = 'AI กำลังตรวจสอบว่าเป็นอาหารจริงและคำนวณสารอาหาร';
  document.getElementById('srv-macros').textContent = 'กรุณารอสักครู่ (ประมาณ 2–4 วินาที)';
  document.getElementById('srv-advice').textContent = '';

  try {
    const { provider, parsed } = await callVisionAi(dataUrl);
    const isFood = Boolean(parsed && parsed.is_food);
    const confidence = Number(parsed && parsed.confidence) || 0;

    if (!isFood || confidence < 0.5) {
      if (card) card.classList.add('rejected');
      if (previewTitle) previewTitle.textContent = '❌ รูปนี้ไม่ใช่อาหาร (ไม่อนุญาตให้บันทึก)';
      document.getElementById('srv-engine-tag').textContent = `Rejected by ${provider}`;
      document.getElementById('srv-kcal').textContent = 'INVALID';
      document.getElementById('srv-kcal').style.color = 'var(--accent-clay)';
      document.getElementById('srv-name').textContent = 'ไม่พบอาหารหรือเครื่องดื่มในภาพนี้';
      document.getElementById('srv-macros').textContent = parsed?.reject_reason || 'ภาพที่ถ่ายไม่ใช่อาหารจริง กรุณาถ่ายรูปอาหารจริงใหม่';
      document.getElementById('srv-advice').textContent = 'ระบบป้องกันการบันทึกเท็จ: ต้องถ่ายรูปอาหารจริงเท่านั้นจึงจะกดบันทึกได้';
      if (btn) btn.disabled = true;
      return;
    }

    const kcal = Math.max(0, Math.round(Number(parsed.kcal) || 0));
    const protein = Math.max(0, Math.round(Number(parsed.protein) || 0));
    const carbs = Math.max(0, Math.round(Number(parsed.carbs) || 0));
    const fat = Math.max(0, Math.round(Number(parsed.fat) || 0));
    const foodName = String(parsed.food_name || 'อาหารที่วิเคราะห์โดย AI').trim();
    const portionDesc = String(parsed.portion_desc || '').trim();
    const advice = String(parsed.advice || '').trim();
    const metaStr = portionDesc
      ? `${portionDesc} · P ${protein}g · C ${carbs}g · F ${fat}g`
      : `P ${protein}g · C ${carbs}g · F ${fat}g`;

    aiVerifiedResult = {
      name: foodName,
      slug: foodName.replace(/[^a-zA-Z0-9ก-๙]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'food',
      kcal,
      protein,
      carbs,
      fat,
      meta: metaStr,
      advice,
      provider,
      confidence
    };

    if (card) card.classList.add('verified');
    if (previewTitle) previewTitle.textContent = `✓ AI ยืนยันเป็นอาหารจริง (${Math.round(confidence * 100)}%)`;
    document.getElementById('srv-engine-tag').textContent = `AI Verified ✓ · ${provider}`;
    document.getElementById('srv-kcal').textContent = `${kcal} kcal`;
    document.getElementById('srv-kcal').style.color = 'var(--accent-forest)';
    document.getElementById('srv-name').textContent = foodName;
    document.getElementById('srv-macros').textContent = metaStr;
    document.getElementById('srv-advice').textContent = advice;
    if (btn) btn.disabled = false;
  } catch (err) {
    if (card) card.classList.add('rejected');
    if (previewTitle) previewTitle.textContent = 'วิเคราะห์ไม่สำเร็จ';
    document.getElementById('srv-engine-tag').textContent = 'AI Scanner Error';
    document.getElementById('srv-kcal').textContent = 'ERR';
    document.getElementById('srv-kcal').style.color = 'var(--accent-clay)';
    document.getElementById('srv-name').textContent = 'ไม่สามารถวิเคราะห์รูปภาพได้';
    document.getElementById('srv-macros').textContent = err.message || 'กรุณาตรวจสอบการตั้งค่า AI Key หรืออินเทอร์เน็ต';
    document.getElementById('srv-advice').textContent = '';
    if (btn) btn.disabled = true;
  }
}

async function handleFoodPhotoSelected(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  pendingPhotoRawKB = Math.max(1, Math.round(file.size / 1024));
  pendingPhotoDataUrl = await compressImageFile(file);
  pendingPhotoSizeKB = Math.max(1, Math.round((pendingPhotoDataUrl.length * 0.75) / 1024));

  const previewBox = document.getElementById('photo-preview-box');
  const previewImg = document.getElementById('photo-preview-img');
  const previewMeta = document.getElementById('photo-preview-meta');
  if (previewImg) previewImg.src = pendingPhotoDataUrl;
  if (previewMeta) previewMeta.textContent = `${pendingPhotoRawKB} KB → ${pendingPhotoSizeKB} KB (JPEG)`;
  if (previewBox) previewBox.classList.add('has-photo');

  await analyzeFoodPhotoWithAI(pendingPhotoDataUrl);
}

function clearPendingPhoto() {
  pendingPhotoDataUrl = null;
  pendingPhotoSizeKB = 0;
  pendingPhotoRawKB = 0;
  aiVerifiedResult = null;
  const input = document.getElementById('server-photo-input');
  if (input) input.value = '';
  const previewBox = document.getElementById('photo-preview-box');
  if (previewBox) previewBox.classList.remove('has-photo');
  resetAiResultCard();
}

async function commitFoodPhotoEntry() {
  if (!aiVerifiedResult || !pendingPhotoDataUrl) return;
  selectedYmd = clampYmdToToday(selectedYmd);
  const f = aiVerifiedResult;
  const nowTime = getCurrentTimeHm();
  const btn = document.getElementById('commit-photo-btn');

  let driveWebViewLink = '';
  let driveFileName = '';

  if (hasValidDriveToken()) {
    try {
      if (btn) {
        btn.disabled = true;
        btn.dataset.uploading = '1';
        btn.textContent = 'กำลังอัปโหลดรูปเข้า Google Drive...';
      }
      const timeCompact = nowTime.replace(':', '');
      driveFileName = `${selectedYmd}_${timeCompact}_${f.slug}_${f.kcal}kcal.jpg`;
      const desc = `KILN AI-Verified Food Log (${f.provider})\nMenu: ${f.name}\nCalories: ${f.kcal} kcal\nMacros: ${f.meta}`;
      const uploaded = await uploadFoodPhotoToGoogleDrive(pendingPhotoDataUrl, driveFileName, selectedYmd, desc);
      driveWebViewLink = uploaded.webViewLink || '';

      if (!state.driveUploads) state.driveUploads = [];
      state.driveUploads.unshift({
        id: uploaded.id || ('drv-' + Date.now()),
        ymd: selectedYmd,
        time: nowTime,
        foodName: f.name,
        kcal: f.kcal,
        macros: f.meta,
        fileName: driveFileName,
        driveFolder: `/${getDriveRootFolderName()}/Photos/${selectedYmd.slice(0, 7)}/${selectedYmd}/`,
        webViewLink: driveWebViewLink,
        sizeKB: pendingPhotoSizeKB,
        rawKB: pendingPhotoRawKB
      });
    } catch (err) {
      console.warn('Photo upload to Drive failed:', err);
    } finally {
      if (btn) {
        delete btn.dataset.uploading;
      }
      updateCommitPhotoBtnLabel();
    }
  }

  state.calendarEntries.unshift({
    id: 'ai-' + Date.now(),
    ymd: selectedYmd,
    time: nowTime,
    category: 'nutrition',
    period: getCurrentMealPeriod(),
    title: f.name,
    meta: f.meta,
    kcal: f.kcal,
    p: f.protein,
    c: f.carbs,
    f: f.fat,
    aiVerified: true,
    aiProvider: f.provider,
    driveFileName,
    driveWebViewLink
  });

  clearPendingPhoto();
  saveState();
  renderAll();
  backdrop.classList.remove('open');
}

document.getElementById('quick-log-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (entryType !== 'workout') return;
  selectedYmd = clampYmdToToday(selectedYmd);
  const title = document.getElementById('entry-title').value.trim();
  const kcal = Math.max(0, parseInt(document.getElementById('entry-kcal').value, 10) || 0);
  const note = document.getElementById('entry-meta').value.trim();
  const nowTime = getCurrentTimeHm();

  state.calendarEntries.unshift({
    id: 'wrk-' + Date.now(),
    ymd: selectedYmd,
    time: nowTime,
    category: 'training',
    period: 'training',
    title,
    meta: note || 'Realfit Smart Watch Session',
    kcal,
    p: 0,
    c: 0,
    f: 0
  });

  saveState();
  renderAll();
  e.target.reset();
  backdrop.classList.remove('open');
});

function exportToGoogleCalendar() {
  recalculateTotalsForDay(selectedYmd);
  const title = encodeURIComponent(`KILN Ledger (${state.name}): ${dayTotals.intakeKcal}/${state.budgetKcal} kcal`);
  const list = (state.calendarEntries || [])
    .filter((e) => e.ymd === selectedYmd)
    .map((e) => `• ${e.time} ${e.title} (${e.category === 'training' && (Number(e.kcal) || 0) > 0 ? '-' : ''}${e.kcal} kcal - ${e.meta})`)
    .join('\n');
  const burnLabel = dayTotals.burnedKcal > 0 ? `-${dayTotals.burnedKcal}` : '0';
  const details = encodeURIComponent(
    `KILN Daily Nutrition & Condo Movement (${state.gmail})\n` +
    `Date: ${selectedYmd}\n` +
    `Intake: ${dayTotals.intakeKcal} kcal | Realfit Burn: ${burnLabel} kcal | Budget: ${state.budgetKcal} kcal\n` +
    `Macros: Protein ${dayTotals.proEaten}g / Carbs ${dayTotals.carbEaten}g / Fat ${dayTotals.fatEaten}g\n\n` +
    `Entries:\n${list || '(No entries)'}`
  );
  window.open(`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&details=${details}`, '_blank');
}

// ============================================================================
// 10. BOOTSTRAP
// ============================================================================
(function bootstrap() {
  resetAiResultCard();
  updateOAuthSetupVisibility();
  renderAiSettingsUI();

  const savedSessionRaw = localStorage.getItem(STORAGE_ACTIVE_USER_KEY);
  if (savedSessionRaw) {
    try {
      const sess = JSON.parse(savedSessionRaw);
      if (sess && sess.email) {
        const cachedRaw = localStorage.getItem(userStorageKey(sess.email));
        const loaded = cachedRaw ? JSON.parse(cachedRaw) : createEmptyUserState(sess);
        loaded.signedIn = true;
        loaded.gmail = sess.email;
        loaded.picture = sess.picture || loaded.picture || '';
        loaded.isInternalTest = Boolean(sess.isInternalTest || loaded.isInternalTest);
        if (!loaded.name) loaded.name = sess.name || '';
        state = loaded;
        if (hasValidDriveToken()) {
          syncNowWithGoogleDrive(false);
        }
      }
    } catch (_) {}
  } else if (isInternalBypassEnabled() && !sessionStorage.getItem('kiln_signed_out_manual')) {
    enterInternalTestMode();
    return;
  }

  renderAll();
})();
