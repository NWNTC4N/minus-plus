// Eksi Saat v2 — classify (Supabase Edge Function)
// PC uygulaması (sadece video başlığını bilir) ya da eklenti (video ID, kanal, açıklama da bilir)
// bir YouTube videosunun bilgilerini gönderir; bu fonksiyon sırayla:
//   0) isteği yapanın giriş yapmış bir kullanıcı olduğunu doğrular,
//   1) video daha önce sınıflandırıldıysa ortak tablodan cevabı döndürür
//      (video ID yoksa anahtar başlığın özetidir: "t:" + sha256(küçük harf başlık)),
//   2) KANAL HAFIZASI: kanalın en az 5 videosu hep aynı sonucu verdiyse yapay zekâya sormadan karar verir,
//   3) kullanıcının günlük yapay zekâ limitini kontrol eder (AI_DAILY_LIMIT, varsayılan 200),
//   4) Gemini'ye sorar, sonucu tabloya ve kanal sayacına yazar.
// (10 saniye kuralı istemcide: kullanıcı videoda 10 sn kalmadan bu fonksiyon çağrılmaz.)
// Eski Chrome eklentisi "classify-video" fonksiyonunu kullanmaya devam eder; bu ayrı bir fonksiyondur.
// Gemini API anahtarı burada (sunucuda) saklanır; eklentiye ve arkadaşlarına hiç gitmez.
//
// Gerekli gizli değişken (Edge Functions -> Secrets):  GEMINI_API_KEY
// İsteğe bağlı:                                         GEMINI_MODEL  (ör. gemini-3.5-flash-lite)
//                                                       AI_DAILY_LIMIT (kullanıcı başına günlük istek, varsayılan 200)
//                                                       CHANNEL_MIN_VIDEOS (kanal hafızası eşiği, varsayılan 5)
// SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY Supabase tarafından otomatik verilir.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash-lite"];

const SYSTEM_PROMPT = `Sen, Türkiye'deki üniversite öğrencilerinin (çoğu mühendislik) kullandığı bir ders çalışma kronometresinin YouTube video sınıflandırıcısısın.
Görevin: verilen video bilgilerine bakıp, bu videoyu izlemenin "ders çalışmak" sayılıp sayılmayacağına karar vermek.

"study" (ders) sayılanlar: ders anlatımı, üniversite/lise dersleri, konu anlatımı, soru çözümü, sınava hazırlık, programlama/mühendislik/bilim/matematik eğitimleri ve tutorial'lar, yabancı dil öğrenme, akademik konferans ve seminerler, bir yazılımın/aracın nasıl kullanılacağını öğreten eğitimler, "study with me" ve ders çalışma müziği/lofi gibi çalışırken arkada açılan içerikler.

"fun" (eğlence) sayılanlar: oyun videoları ve yayınları, vlog, müzik klipleri, tepki (reaction) videoları, şaka/eğlence, spor, dizi/film/anime içerikleri ve özetleri, magazin, gündem ve haber yorumu, sohbet podcast'leri, ürün inceleme/kutu açılışı, alışveriş, motivasyon konuşmaları, "ilginç bilgiler" tarzı genel kültür eğlencesi, shorts.

Kararsız kalırsan "fun" seç ve confidence değerini düşük ver. Başlık Türkçe ya da İngilizce olabilir.
reason alanına Türkçe, en fazla 12 kelimelik kısa bir gerekçe yaz.`;

// Aynı kullanıcıdan dakikada en fazla 30 istek (kötüye kullanıma karşı basit önlem)
const hits = new Map<string, number[]>();
function rateLimited(key: string) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < 60000);
  arr.push(now);
  hits.set(key, arr);
  return arr.length > 30;
}

// Geçici yoğunluk: istemci bunu "biraz sonra tekrar dene" diye anlar (HTTP 503)
class BusyError extends Error {}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

function dbHeaders() {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const h: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (key.startsWith("eyJ")) h.Authorization = "Bearer " + key;
  return h;
}

// İsteği yapan kullanıcıyı Supabase Auth'a sorarak doğrular
async function getUserId(req: Request): Promise<string | null> {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const apikey = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, { headers: { apikey, Authorization: auth } });
  if (!r.ok) return null;
  const u = await r.json();
  return u?.id || null;
}

async function rpc(fn: string, args: Record<string, unknown>) {
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/${fn}`, {
    method: "POST", headers: dbHeaders(), body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

async function channelVerdict(channelId: string) {
  if (!channelId) return null;
  const min = Number(Deno.env.get("CHANNEL_MIN_VIDEOS") || 5);
  const url = `${Deno.env.get("SUPABASE_URL")}/rest/v1/channel_stats?channel_id=eq.${encodeURIComponent(channelId)}&select=study_count,fun_count`;
  const r = await fetch(url, { headers: dbHeaders() });
  if (!r.ok) return null;
  const c = (await r.json())[0];
  if (!c) return null;
  if (c.study_count >= min && c.fun_count === 0) return { verdict: "study", reason: `Kanalın ${c.study_count} videosu da ders` };
  if (c.fun_count >= min && c.study_count === 0) return { verdict: "fun", reason: `Kanalın ${c.fun_count} videosu da eğlence` };
  return null;
}

async function titleKey(title: string): Promise<string> {
  const norm = title.toLowerCase().replace(/\s+/g, " ").trim()
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(norm))
  const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("")
  return "t:" + hex.slice(0, 40)
}

async function getCached(videoId: string) {
  const url = `${Deno.env.get("SUPABASE_URL")}/rest/v1/video_verdicts?video_id=eq.${encodeURIComponent(videoId)}&select=verdict,reason`;
  const r = await fetch(url, { headers: dbHeaders() });
  if (!r.ok) return null;
  const rows = await r.json();
  return rows[0] || null;
}

async function saveVerdict(row: Record<string, unknown>) {
  const url = `${Deno.env.get("SUPABASE_URL")}/rest/v1/video_verdicts?on_conflict=video_id`;
  await fetch(url, {
    method: "POST",
    headers: { ...dbHeaders(), Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(row),
  });
}

async function askGemini(info: { title: string; channel: string; category: string; description: string; keywords: string[]; titleOnly?: boolean }) {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) throw new Error("GEMINI_API_KEY tanımlı değil (Edge Functions -> Secrets)");

  const userText =
    (info.titleOnly ? "(Sadece video başlığı biliniyor; kanal ve açıklama yok. Başlığa göre karar ver.)\n" : "") +
    `Başlık: ${info.title}\n` +
    `Kanal: ${info.channel}\n` +
    `YouTube kategorisi: ${info.category || "bilinmiyor"}\n` +
    `Etiketler: ${info.keywords.join(", ") || "-"}\n` +
    `Açıklama (ilk kısım):\n${info.description || "-"}`;

  const body = {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [{ role: "user", parts: [{ text: userText }] }],
    generationConfig: {
      temperature: 0,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          verdict: { type: "STRING", enum: ["study", "fun"] },
          confidence: { type: "NUMBER" },
          reason: { type: "STRING" },
        },
        required: ["verdict", "confidence", "reason"],
      },
    },
  };

  const preferred = Deno.env.get("GEMINI_MODEL");
  const models = preferred ? [preferred, ...FALLBACK_MODELS.filter((m) => m !== preferred)] : FALLBACK_MODELS;
  let lastErr = "";
  let busy = false;
  for (const model of models) {
    // Geçici hatalarda (503 yoğun, 500, 429 hız sınırı) aynı modeli kısa beklemeyle 2 kez daha dene,
    // yine olmazsa listedeki sıradaki modele geç.
    let r: Response | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(body),
      });
      if (![429, 500, 503].includes(r.status)) break;
      busy = true;
      if (attempt < 2) await new Promise((res) => setTimeout(res, 700 * (attempt + 1) ** 2)); // 0.7 sn, 2.8 sn
    }
    if (!r) continue;
    if (r.status === 404) { lastErr = `${model} bulunamadı`; continue; } // model adı değişmişse sıradakini dene
    if ([429, 500, 503].includes(r.status)) { lastErr = `${model} yoğun (${r.status})`; continue; }
    if (!r.ok) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const data = await r.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Gemini boş cevap döndü");
    const out = JSON.parse(text);
    let verdict = out.verdict === "study" ? "study" : "fun";
    if (typeof out.confidence === "number" && out.confidence < 0.6) verdict = "fun"; // emin değilse ders sayma
    return { verdict, reason: String(out.reason || "").slice(0, 120), model };
  }
  if (busy) throw new BusyError("Yapay zekâ şu an çok yoğun (" + lastErr + "), biraz sonra tekrar denenecek");
  throw new Error("Hiçbir Gemini modeli bulunamadı: " + lastErr + ". GEMINI_MODEL secret'ını güncel bir model adıyla ayarla.");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST bekleniyor" }, 405);

  try {
    const userId = await getUserId(req);
    if (!userId) return json({ error: "Giriş yapılmamış" }, 401);
    if (rateLimited(userId)) return json({ error: "Çok fazla istek, biraz bekle" }, 429);

    const p = await req.json();
    const rawId = String(p.videoId || "");
    if (rawId && !/^[\w-]{11}$/.test(rawId)) return json({ error: "Geçersiz videoId" }, 400);
    const info = {
      title: String(p.title || "").slice(0, 200),
      channel: String(p.channel || "").slice(0, 100),
      channelId: String(p.channelId || "").slice(0, 40),
      category: String(p.category || "").slice(0, 50),
      description: String(p.description || "").slice(0, 1200),
      keywords: (Array.isArray(p.keywords) ? p.keywords : []).slice(0, 15).map((k: unknown) => String(k).slice(0, 40)),
    };
    if (!info.title) return json({ error: "Başlık eksik" }, 400);
    const titleOnly = !rawId;
    const videoId = rawId || await titleKey(info.title);

    const cached = await getCached(videoId);
    if (cached) return json({ verdict: cached.verdict, reason: cached.reason, source: "cache" });

    const byChannel = await channelVerdict(info.channelId);
    if (byChannel) {
      await saveVerdict({ video_id: videoId, ...byChannel, title: info.title, channel: info.channel, channel_id: info.channelId || null, source: "channel" });
      return json({ ...byChannel, source: "channel" });
    }

    const limit = Number(Deno.env.get("AI_DAILY_LIMIT") || 200);
    const used = await rpc("bump_ai_usage", { p_user: userId });
    if (used > limit) return json({ error: "Bugünkü yapay zekâ limitin doldu", limit: true }, 429);

    const r = await askGemini({ ...info, titleOnly });
    await saveVerdict({ video_id: videoId, verdict: r.verdict, reason: r.reason, title: info.title, channel: info.channel, channel_id: info.channelId || null, source: "ai", model: r.model });
    if (info.channelId) await rpc("bump_channel", { p_channel_id: info.channelId, p_channel: info.channel, p_verdict: r.verdict });
    return json({ verdict: r.verdict, reason: r.reason, source: "ai" });
  } catch (e) {
    const busy = e instanceof BusyError;
    return json({ error: String((e as Error).message || e), retry: busy }, busy ? 503 : 500);
  }
});
