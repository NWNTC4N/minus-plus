# Eksi Saat ⏱️➖

Ders çalışırken **ileri**, sosyal medyada/oyunda **geri** sayan kronometre. 3 saat çalışıp 5 saat TikTok izleyen kişinin sayacında **−2:00:00** yazar. Arkadaşlar ortak bir tabloda canlı olarak birbirini görür.

```
eksi-saat/
├── extension/        → Chrome/Edge eklentisi (sayaç + yasaklı site takibi)
│   └── board/        → eklentinin içindeki arkadaş tablosu (leaderboard'un kopyası)
├── leaderboard/      → arkadaş tablosu web sitesi (eklentisi olmayanlar da açabilir)
└── supabase/
    └── schema.sql    → ortak veritabanı tabloları
```

---

## 1. Eklentiyi kur (herkes, ~1 dk)

1. Klasörü zipten çıkar.
2. Chrome'da `chrome://extensions` adresine git (Edge: `edge://extensions`).
3. Sağ üstten **Geliştirici modu**nu aç.
4. **Paketlenmemiş öğe yükle**ye bas ve `extension` klasörünü seç.
5. Yapboz simgesinden **Eksi Saat**'i sabitle (📌).

Bu kadarıyla tek başına çalışır. Arkadaş tablosu için 2. adım gerekli.

## 2. Ortak veritabanını kur (grupta sadece bir kişi, ~5 dk)

[Supabase](https://supabase.com) ücretsiz bir veritabanı hizmeti. Ücretsiz plan bir arkadaş grubu için fazlasıyla yeter.

1. supabase.com'da hesap aç ve **New project** oluştur (bölge olarak Frankfurt/Avrupa yakın olur).
2. Sol menüden **SQL Editor → New query**'yi aç, `supabase/schema.sql` dosyasının tamamını yapıştır ve **Run**'a bas.
3. **Project Settings → API Keys** (ya da **Data API**) sayfasından şunları kopyala:
   - **Project URL**: `https://xxxxxxxx.supabase.co`
   - **Publishable key** (`sb_publishable_...`) ya da eski tip **anon public** anahtar (`eyJ...`)
   - ⚠️ **secret / service_role** anahtarını asla kullanma ve kimseyle paylaşma.
4. Bir **grup kodu** uydur, örneğin `gtu-ee-final`.
5. URL, anahtar ve grup kodunu arkadaşlarına gönder.

## 3. Eklentiyi gruba bağla (herkes)

Eklenti simgesi → ⚙️ **Ayarlar** → *Arkadaş tablosu* bölümü:
kullanıcı adı, grup kodu, URL ve anahtarı gir → **Bağlantıyı test et** → **Kaydet**.

Popup'taki **🏆 Arkadaş tablosu** butonu tabloyu açar.

## 4. (İsteğe bağlı) Tabloyu herkese açık bir siteye koy

Eklentisi olmayan biri de (ör. telefondan) tabloyu görmek isterse `leaderboard/` klasörünü ücretsiz bir yere yükle:

- **GitHub Pages:** yeni repo aç → `leaderboard` içindeki 3 dosyayı yükle → Settings → Pages → *Deploy from branch*.
- Ya da **Netlify Drop** (app.netlify.com/drop): klasörü sürükle-bırak.

Sitede bir kez bağlandıktan sonra **🔗 Linki kopyala** butonu, ayarları içeren bir link üretir. Arkadaşlar o linke tıklayınca hiçbir şey girmeden tabloyu görür.
Bağlantı olmadan bakmak için sonuna `#demo=1` ekle.

---

## Alarm 🚨

Oturum açıkken yasaklı bir siteye girildiği anda bilgisayardan alarm sesi çalar ve ekranın köşesinde bildirim çıkar. Sitede kalmaya devam edilirse alarm (varsayılan olarak) 2 dakikada bir tekrarlar. Ayarlardan ses tipi (siren / bip / zil), ses düzeyi, tekrar aralığı ve bildirim açılıp kapatılabilir. **🔊 Sesi dene** butonu ile önceden dinlenebilir. Mola verildiyse ya da oturum yoksa alarm çalmaz.

Not: Windows'ta "Odaklanma / Rahatsız etmeyin" modu açıksa bildirim görünmez, ama alarm sesi yine de çalar.

## YouTube ders videosu tespiti (yapay zekâ) 🎬

YouTube yasaklı listedeyken bile **ders videoları çalışma sayılır**, eğlence videoları geri saydırır. Her video için karar şu sırayla verilir:

1. **Senin düzeltmen:** popup'taki "Yanlış: …" butonuyla verdiğin karar her şeyin önüne geçer.
2. **Ders kanalları listen:** Ayarlar → *Her zaman ders sayılan kanallar*.
3. **YouTube'un kendi kategorisi:** *Education* → ders; *Gaming, Music, Comedy, Sports, Film & Animation…* → eğlence. Bunlar yapay zekâya hiç sorulmaz.
4. **Yapay zekâ (Gemini):** Kalan videoların başlığı, kanalı, etiketleri ve açıklamasının ilk kısmı Supabase'deki `classify-video` fonksiyonuna gider. Fonksiyon Gemini'ye sorar, cevabı `video_verdicts` tablosuna yazar. Aynı videoya ikinci kez sorulmaz, grubun tamamı bu önbelleği ortak kullanır.

Karar gelene kadar (1–3 sn) sayaç durur ve rozette `?` görünür. **Shorts her zaman eğlencedir.** Tabloda herkesin çalışma süresinin ne kadarının YouTube'dan geldiği ayrıca görünür (🎬 kolonu).

### Kurulum (grubu kuran kişi, ~10 dk)

**a) Veritabanını güncelle:** SQL Editor'da `supabase/schema.sql`'in yeni halini yapıştır ve **Run**'a bas. Tekrar çalıştırmak güvenli, eski veriler silinmez.

**b) Ücretsiz Gemini anahtarı al:** [aistudio.google.com](https://aistudio.google.com) → **Get API key** → **Create API key**. Ücretsiz katman bir arkadaş grubuna yeter. Faturalandırma (billing) **ekleme**, böylece kota dolsa bile para çıkmaz, sadece o gün yapay zekâ cevap vermez.

**c) Anahtarı Supabase'e gizli olarak kaydet:** Supabase paneli → **Edge Functions** → **Secrets** → **Add new secret**
- Name: `GEMINI_API_KEY`
- Value: Gemini anahtarın

**d) Fonksiyonu yükle:** **Edge Functions** → **Deploy a new function** → **Via Editor**
- Fonksiyon adı **tam olarak** `classify-video` olmalı.
- Editördeki örnek kodu sil, `supabase/functions/classify-video/index.ts` dosyasının tamamını yapıştır ve **Deploy**'a bas.

**e) JWT doğrulamasını kapat:** Fonksiyonun sayfası → **Details / Settings** → *Verify JWT* (JWT doğrulama) seçeneğini **kapat** ve kaydet. Sebebi: yeni tip `sb_publishable_` anahtarlar JWT değil, bu ayar açıkken fonksiyon 401 hatası verir.

**f) Eklentiyi güncelle:** `extension` klasörünü değiştir ve `chrome://extensions` sayfasında ↻'ye bas. Chrome YouTube sayfalarını okuma izni isteyebilir, onayla.

**Deneme:** Oturum başlat, YouTube'da bir ders videosu aç. Popup'ta önce "🔍 kontrol ediliyor", 1–3 saniye sonra "📚 Ders sayılıyor · … (yapay zekâ)" görmelisin. Hata olursa popup'taki video kutusu sebebini yazar (ör. "Kontrol edilemedi: GEMINI_API_KEY tanımlı değil"). Böyle bir hatada o video 5 dakika boyunca eğlence sayılır, sonra tekrar denenir.

**Gizlilik notu:** Videonun başlığı, kanalı ve açıklaması sınıflandırma için Google'a (Gemini) gider. Hangi videoların ders sayıldığı, anahtarı bilen herkesin okuyabileceği ortak tabloda durur. Kimin hangi videoyu izlediği bu tabloda yazmaz, ama arkadaş tablosunda "paylaşım" açıksa izlediğin ders videosunun adı görünür.

## Sayaç nasıl karar veriyor?

| Durum | Sayaç |
|---|---|
| Chrome'da yasaklı olmayan bir sekme açık | ➕ ileri sayar |
| Aktif sekme yasaklı listede (tiktok.com, youtube.com…) | ➖ geri sayar (fare/klavyeye dokunmasan da) |
| Başka sekmedesin ama arka planda yasaklı bir sitede ses/video çalıyor | ➖ geri sayar (sekmeyi sessize alırsan saymaz) |
| X dakika (varsayılan 10) hiç fare/klavye kullanılmadı | ⏸ durur (masadan kalktın) |
| Ekran kilitli / bilgisayar uykuda | ⏸ durur |
| Chrome dışında bir uygulamadasın (PDF, Word, IDE) | ➕ ileri sayar (ayarlardan "durdur" yapılabilir). Ama arkada açık Chrome penceresinde yasaklı site duruyorsa geri sayar: Chrome'u simge durumuna küçült |
| YouTube'da yapay zekânın ders dediği video (oynarken) | ➕ ileri sayar (🎬 olarak ayrıca kaydedilir) |
| YouTube'da video kontrol ediliyor (1–3 sn) | ⏸ durur |
| **Mola** butonu | ⏸ durur |

Teknik not: Chrome, eklentinin arka plan kodunu birkaç saniye sonra uyutabilir. Bu yüzden sayaç `setInterval` ile değil, **olay tabanlı** çalışır: her sekme/odak değişiminde ve 30 saniyede bir, son kayıttan bu yana geçen süre bir önceki moda (çalışma ya da kayıp) eklenir. 3 dakikadan uzun boşluklar (uyku, Chrome kapalı) hiç sayılmaz.

Varsayılan yasaklı liste: tiktok, instagram, youtube, x/twitter, facebook, reddit, twitch, kick, netflix, prime video, disney+, 9gag, poki, crazygames. Ayarlardan değiştirilebilir. YouTube'dan ders izliyorsan listeden çıkarabilirsin.

## Bilinen sınırlar (dürüst liste)

- **Telefon takip edilmiyor.** TikTok'u telefondan izleyen kişi şu an yakalanmaz. Bkz. yol haritası.
- **Masaüstü oyunlar/uygulamalar** (Steam, Discord, LoL) görülmüyor. Eklenti sadece Chrome sekmelerini görebilir.
- **Hile:** eklentiyi kapatmak ya da Chrome yerine başka tarayıcı kullanmak mümkün. Tablo bunu ⚠️ *Bağlantı yok* olarak gösterir: arkadaş grubunda sosyal baskı yeterli caydırıcı 🙂
- **Güvenlik:** publishable/anon anahtar herkese açık olacak şekilde tasarlanmıştır. Ama bu basit modelde anahtarı bilen biri başkasının satırını değiştirebilir. Arkadaş grubu için yeterli. Ciddi kullanımda Supabase Auth ile giriş eklenmeli (yol haritası).

## Yol haritası

1. ✅ **Faz 1:** Chrome eklentisi, Supabase senkronu, canlı arkadaş tablosu, alarm, YouTube ders videosu tespiti (yapay zekâ)
1. **Sıradaki: Kamera ile dikkat kontrolü.** Bilgisayar kamerasından (OpenCV/MediaPipe) kullanıcının telefona bakıp bakmadığını ya da masada olup olmadığını tespit etmek.
2. **Faz 2: Masaüstü yardımcısı (Windows).** Küçük bir Python programı, öndeki pencerenin işlem adını okur (`GetForegroundWindow` + `psutil`). `steam.exe`, `LeagueClient.exe`, `Discord.exe` gibi listedeki programlarda geri sayar ve aynı Supabase tablosuna yazar.
3. **Faz 3: Android uygulaması.** `UsageStatsManager` ile öndeki uygulamayı okur (kullanıcı "Kullanım erişimi" izni verir). TikTok/Instagram/oyunlar geri saydırır. Asıl kazanç burada.
4. **Faz 4: iPhone.** Apple'ın Screen Time API'si (`DeviceActivity`) anlık bilgi vermiyor, sadece "seçili uygulamalarda X dakika dolunca haber ver" eşikleri var. Bu eşiklerle dakikalık yaklaşık takip yapılabilir. Yıllık 99$ Apple Developer hesabı ve Family Controls izni gerekiyor.
5. **Ekstralar:** Supabase Auth ile giriş, haftalık "en çok eksiye düşen" rozeti, grup hedefi ("bu hafta toplam +40 saat").
