/**
 * KILN Fitness Tracker — Configuration (Google OAuth + Free Vision AI)
 *
 * 1) Google OAuth Web Client ID (ฟรี):
 *    สร้างที่ https://console.cloud.google.com/apis/credentials
 *    Authorized JavaScript origins:
 *    - https://playouer-cpu.github.io
 *    - http://localhost:8088
 *
 * 2) AI_PROXY_URL (Optional — ฟรีผ่าน Cloudflare Workers):
 *    หาก deploy ไฟล์ cloudflare-ai-proxy.js บน Cloudflare Workers (ฟรี 100,000 req/วัน)
 *    นำ URL มาใส่ตรงนี้ เพื่อให้ทุกคนใช้งาน AI สแกนอาหารได้โดยไม่ต้องใส่ Key บนมือถือ
 *    (หรือเว้นว่างไว้ แล้วใส่ Free Gemini/Groq API Key ในหน้า Profile ของแอปเองได้ทันที)
 */
window.KILN_CONFIG = {
  GOOGLE_CLIENT_ID: "",
  DRIVE_ROOT_FOLDER: "KILN_Fitness_Tracker",
  AI_PROXY_URL: "",
  // โหมดทดสอบภายในชั่วคราว (ตั้งเป็น false เมื่อเชื่อม Backend Server จริงแล้ว)
  INTERNAL_TEST_BYPASS: true
};
