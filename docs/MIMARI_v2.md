# Eksi Saat v2 — Mimari

Hedef: Chrome eklentisinden; hesaplı, çok cihazlı ve herkese açık bir ürüne geçmek.
Sıra: **PC uygulaması → kamera ile görüntü işleme → Android → iPhone**.

## Genel resim

```
 ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐
 │ PC uygulaması│  │Chrome eklenti│  │   Android    │  │  (iPhone)    │
 │  Electron    │  │ site+YouTube │  │  (sonra)     │  │  (sonra)     │
 │ öndeki prog. │  │              │  │ öndeki uyg.  │  │              │
 │ kamera (MP)  │  │              │  │              │  │              │
 └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘
        │   heartbeat(cihaz, "study"/"distract"/"idle", ayrıntı)   │
        └─────────────────┴────────┬────────┴──────────────────┘
                                   ▼
                    ┌───────────────────────────────┐
                    │ Supabase                      │
                    │  Auth (e-posta kodu, Google)  │
                    │  Postgres + RLS               │
                    │  _tick(): SÜREYİ SUNUCU SAYAR │
                    │  classify-video (Gemini)      │
                    └───────────────────────────────┘
```

### Temel kurallar
1. **Süreyi sunucu sayar.** İstemciler yalnızca "şu an ne yapıyorum" der (`heartbeat`). "5 saat çalıştım" diye bir şey yazamazlar. Tablolara doğrudan yazma yetkisi yok, her şey kontrol eden fonksiyonlardan (RPC) geçer.
2. **Birleşik durum:** Herhangi bir cihazda dikkat dağıtıcı bir şey açıksa geri sayar. Yoksa herhangi bir cihazda çalışma varsa ileri sayar. Yoksa durur. 90 saniyedir haber vermeyen cihaz hesaba katılmaz. 3 dakikadan uzun boşluk (uyku, internet yok) hiç sayılmaz.
3. **Gizlilik:** Herkes yalnızca kendi verisini ve aynı gruptaki kişilerin verisini görür. Kamera görüntüsü cihazdan çıkmaz, sunucuya sadece "kamera doğruladı: evet/hayır" gider. Kullanıcı ayrıntı paylaşımını (hangi site, hangi video) kapatabilir. Hesap silme tek tıkla yapılır ve bütün veriyi siler.

## Veritabanı (`supabase/v2/schema_v2.sql`)

| Tablo | İçerik |
|---|---|
| `profiles` | kullanıcı adı, görünen ad, ayrıntı paylaşımı (giriş yapınca otomatik açılır) |
| `groups`, `group_members` | gruplar, davet kodu, üyeler (en fazla 50 kişi) |
| `devices` | her kurulum (windows / android / extension …), kullanıcı başına en fazla 10 |
| `device_status` | her cihazın son bildirdiği durum |
| `sessions` | oturumlar ve süreler: çalışma, kayıp, 🎬 YouTube'dan gelen, 📷 kamerayla doğrulanmış |
| `video_verdicts` | ortak video kararları (kimin izlediği yazmaz) |
| `channel_stats` | kanal hafızası: kanal başına ders/eğlence sayısı |
| `ai_usage` | kullanıcı başına günlük yapay zekâ kullanımı |

**RPC'ler:** `register_device`, `heartbeat`, `start_session`, `pause_session`, `end_session`, `set_username`, `create_group`, `join_group`, `leave_group`, `group_board`, `delete_account`

**Test edildi (yerel PostgreSQL 16, sahte Supabase auth ile):** iki cihazlı birleşik mod, YouTube süresi, mola, uyku boşluğu, 6 farklı hile denemesi, grup gizliliği, yanlış davet kodu, hesap silme, giriş yapmamış erişim.

## Yapay zekâ maliyeti (`supabase/v2/functions/classify-video`)

Bir YouTube videosu için karar sırası:

1. **İstemci:** kullanıcının kendi düzeltmesi, ders kanalları listesi, YouTube kategorisi. **Videoda 10 saniyeden az kalındıysa hiç sorulmaz.**
2. **Sunucu, ortak önbellek:** bu videoya daha önce herhangi bir kullanıcı için karar verildiyse aynısı döner.
3. **Sunucu, kanal hafızası:** kanalın en az 5 videosu hep aynı sonucu verdiyse yapay zekâya sorulmaz.
4. **Sunucu, günlük limit:** kullanıcı başına `AI_DAILY_LIMIT` (varsayılan 200).
5. **Gemini Flash-Lite:** farklı video başına yaklaşık 0,0003$.
6. *(İleride)* **BYOK:** kullanıcı kendi Gemini anahtarını bağlarsa istek doğrudan onun cihazından gider.
7. *(İleride)* **Kendi modelimiz:** biriken kararlarla eğitilmiş, cihazda çalışan küçük bir sınıflandırıcı.

## PC uygulaması: teknoloji seçimi

**Electron + TypeScript + React (Vite ile)**

Neden Flutter değil? Asıl hedefin görüntü işleme. MediaPipe'in yüz noktaları, kafa açısı ve nesne tanıma modelleri JavaScript/WebAssembly ile Electron'da sorunsuz çalışıyor. Flutter'ın masaüstünde ise MediaPipe desteği yok, her şeyi elle kurmak gerekirdi. Ayrıca:

- **Öndeki program:** `get-windows` paketi Windows ve macOS'ta öndeki programın adını ve pencere başlığını verir (Steam, LoL, Discord…).
- **Profesyonel dağıtım:** kurulum dosyası (`electron-builder`), otomatik güncelleme, sistem tepsisi simgesi, Windows açılınca başlama.
- **Kod paylaşımı:** sayaç mantığı, Supabase istemcisi ve video kuralları TypeScript ile yazılır. Bu kod Chrome eklentisinde de, ileride React Native ile yapılacak Android uygulamasında da kullanılır.
- **Bedeli:** Electron uygulamaları büyüktür (~100 MB) ve Flutter'a göre daha fazla RAM kullanır. Bir masaüstü zamanlayıcısı için kabul edilebilir.

**Giriş:** Önce **e-postaya gelen 6 haneli kod** ile başlıyoruz, çünkü Google OAuth kurulumu gerektirmez. "Google ile giriş" bir sonraki adımda eklenir: sistem tarayıcısında açılır ve `eksisaat://` bağlantısıyla uygulamaya döner.

### PC uygulaması 1. sürümünün kapsamı
- [ ] Giriş (e-posta kodu), kullanıcı adı seçimi
- [ ] Sayaç ekranı (başlat / mola / bitir), sistem tepsisi rozeti
- [ ] Öndeki programı izleme ve yasaklı programlar listesi (oyunlar, Discord…)
- [ ] Gruplar: kur / davet koduyla katıl / canlı tablo
- [ ] Alarm (eklentideki sesler)
- [ ] Chrome eklentisini yeni hesaba bağlama (site ve YouTube ayrımı eklentide kalır)
- [ ] Kurulum dosyası

### 2. sürüm: kamera (MediaPipe)
1. Masada mısın? (yüz var/yok): klavye boşta kuralının yerine geçer
2. Kalibrasyon: "ekrana bak" / "notlarına bak"
3. Telefon tespiti ve kafa açısı, 15–20 saniyelik süreklilik kuralıyla
4. Canlı önizleme sayfası: yüz noktalarını, açıyı ve telefon kutusunu çizer
5. 📷 doğrulanmış çalışma süresi
