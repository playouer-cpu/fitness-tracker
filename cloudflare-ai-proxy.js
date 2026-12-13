/**
 * KILN Fitness Tracker — Free Cloudflare Worker AI Proxy (0 Baht / 100,000 req/day free)
 *
 * วิธี Deploy ฟรีใน 2 นาที (ซ่อน API Key ปลอดภัย 100% บน Server):
 * 1. ไปที่ https://dash.cloudflare.com -> Workers & Pages -> Create Worker
 * 2. วางโค้ดนี้ลงไป แล้วกด Deploy
 * 3. ไปที่ Settings -> Variables and Secrets -> Add Secret:
 *    - GEMINI_API_KEY (สร้างฟรี 0 บาท ไม่ต้องผูกบัตรที่ https://aistudio.google.com/apikey)
 *    (หรือใส่ GROQ_API_KEY ฟรีที่ https://console.groq.com/keys)
 * 4. นำ Worker URL (เช่น https://kiln-ai.yourname.workers.dev) ไปใส่ใน config.js -> AI_PROXY_URL
 */

const FOOD_ANALYSIS_PROMPT = `You are a strict Thai nutritionist and food image verifier for a fitness tracker app.
Analyze the attached image carefully and respond ONLY with valid JSON matching this exact schema:
{
  "is_food": boolean,
  "confidence": number (0.0 to 1.0),
  "reject_reason": string (Thai explanation if is_food is false, else empty string ""),
  "food_name": string (accurate Thai dish/drink name, e.g. "ข้าวกะเพราหมูกรอบ + ไข่ดาว", empty if not food),
  "portion_desc": string (Thai estimated portion size, e.g. "1 จาน · ข้าว 1.5 ทัพพี · หมูกรอบ 80g"),
  "kcal": integer (total estimated calories),
  "protein": integer (grams),
  "carbs": integer (grams),
  "fat": integer (grams),
  "advice": string (short concise Thai nutrition feedback, 1 sentence)
}
Rules:
- Be strict: if the photo does NOT clearly show real edible food, snacks, or drinks (e.g., desk, wall, keyboard, person, floor, blank screen, cartoon, screenshot of text), you MUST set "is_food": false and explain in Thai in "reject_reason".
- Do NOT under-estimate calories. Include oil, sauces, fried batter, rice, and sugar realistically.`;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== "POST") {
      return Response.json({ ok: false, error: "Method not allowed" }, { status: 405, headers: CORS_HEADERS });
    }

    try {
      const { image } = await request.json();
      if (!image || !image.includes("base64,")) {
        return Response.json({ ok: false, error: "Missing base64 image" }, { status: 400, headers: CORS_HEADERS });
      }
      const base64Data = image.split("base64,")[1];
      const mimeType = (image.match(/data:(.*?);/) || [])[1] || "image/jpeg";

      // 1. Prefer Gemini 2.5 Flash Free Tier
      if (env.GEMINI_API_KEY) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${env.GEMINI_API_KEY}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{
                parts: [
                  { text: FOOD_ANALYSIS_PROMPT },
                  { inline_data: { mime_type: mimeType, data: base64Data } }
                ]
              }],
              generationConfig: {
                temperature: 0.2,
                responseMimeType: "application/json"
              }
            })
          }
        );
        const data = await res.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) {
          throw new Error(data?.error?.message || "Gemini returned empty response");
        }
        const parsed = JSON.parse(rawText);
        return Response.json({ ok: true, provider: "Gemini 2.5 Flash (Proxy)", result: parsed }, { headers: CORS_HEADERS });
      }

      // 2. Fallback to Groq Llama 4 Scout Vision Free Tier
      if (env.GROQ_API_KEY) {
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.GROQ_API_KEY}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: "meta-llama/llama-4-scout-17b-16e-instruct",
            temperature: 0.2,
            response_format: { type: "json_object" },
            messages: [{
              role: "user",
              content: [
                { type: "text", text: FOOD_ANALYSIS_PROMPT },
                { type: "image_url", image_url: { url: image } }
              ]
            }]
          })
        });
        const data = await res.json();
        const rawText = data?.choices?.[0]?.message?.content;
        if (!rawText) {
          throw new Error(data?.error?.message || "Groq returned empty response");
        }
        const parsed = JSON.parse(rawText);
        return Response.json({ ok: true, provider: "Groq Vision (Proxy)", result: parsed }, { headers: CORS_HEADERS });
      }

      return Response.json(
        { ok: false, error: "Server missing GEMINI_API_KEY or GROQ_API_KEY secret" },
        { status: 500, headers: CORS_HEADERS }
      );
    } catch (err) {
      return Response.json({ ok: false, error: err.message || "Analysis failed" }, { status: 500, headers: CORS_HEADERS });
    }
  }
};
