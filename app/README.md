# Eksi Saat — PC uygulaması (v0.1)

Electron + React + TypeScript. Hesaplı, çok cihazlı v2 veritabanını kullanır.

## Neler var
- E-postaya gelen kodla giriş (şifre yok), kullanıcı adı seçimi
- Sayaç: başlat / mola / bitir. **Süreyi sunucu sayar**, uygulama sadece "şu an ne yapıyorum" bildirir.
- **Öndeki program takibi:** yasaklı programlar (oyunlar, Steam, Discord…) ve tarayıcı başlığında yasaklı kelimeler (TikTok, Instagram, YouTube…) geri saydırır.
- **Boşta algılama:** X dakika klavye/fare kullanılmazsa çalışma durur. Yasaklı bir şey açıksa boşta olsan da geri sayar.
- **Çok cihaz:** aynı hesapla açık başka bir cihaz dikkat dağıtıcı bildirirse bu bilgisayarda da geri sayar ("başka bir cihazda" yazar).
- Gruplar: kur, davet koduyla katıl, canlı sıralama (bugün / bu hafta)
- Alarm sesi ve bildirim, sistem tepsisi (X'e basınca tepsiye gizlenir), Windows açılışında başlama
- Ayarlar: "Bu programı yasakla" düğmesi, listeler, ayrıntı paylaşımı, çıkış, hesabı silme

## Kurulum

### 1) Supabase (bir kez)
1. **SQL Editor → New query:** `../supabase/v2/schema_v2.sql` dosyasının tamamını yapıştır ve **Run**'a bas. v1 tabloları (eklentinin kullandıkları) bozulmaz, eklenti çalışmaya devam eder.
2. **Authentication → Emails (Email Templates):** Supabase varsayılan olarak giriş *bağlantısı* gönderir, biz *kod* istiyoruz. **Magic Link** ve **Confirm signup** şablonlarının ikisinin de gövdesini şununla değiştir ve kaydet:
   ```html
   <h2>Eksi Saat giriş kodun</h2>
   <p>Uygulamaya bu kodu gir:</p>
   <p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p>
   <p>Bu isteği sen yapmadıysan e-postayı yok sayabilirsin.</p>
   ```
3. **Bilmen gereken sınır:** Supabase'in yerleşik e-posta servisi sadece **Supabase organizasyonundaki ekip üyelerinin** adreslerine ve **saatte en fazla 2** e-posta gönderir. Şimdilik sadece Supabase'e kayıtlı kendi e-postanla giriş yapabilirsin. Arkadaşların için ücretsiz bir SMTP servisi (Brevo, Resend vb.) bağlayacağız: **Authentication → SMTP Settings**.

### 2) Windows'ta çalıştırma
PowerShell'i aç:
```powershell
cd C:\Users\ahmet\dev\eksi-saat\app
npm install
npm run dev
```
- `npm install` ilk seferde birkaç dakika sürer (Electron ~100 MB indirir).
- "running scripts is disabled on this system" hatası çıkarsa bir kez şunu çalıştır:
  `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, ya da `npm` yerine `npm.cmd` yaz.
- `npm run dev` uygulamayı geliştirme modunda açar. Kodu değiştirince arayüz kendini yeniler.

### 3) İlk kullanım
1. E-postanı yaz → gelen kodu gir → kullanıcı adı seç
2. **Başlat**'a bas, YouTube ya da bir oyun aç: sayaç geri saymaya geçmeli, alarm çalmalı.
3. ⚙️ → "Şu an öndeki program" kutusu programların gerçek işlem adlarını gösterir. Yasaklamak istediğin bir programı açıp oradan **Bu programı yasakla**'ya bas.

## Klasör yapısı
```
app/
├── src/main/          Electron ana süreci
│   ├── index.ts       pencere, tepsi, IPC, uyku/kilit olayları
│   └── foreground.ts  öndeki pencereyi izleyen gizli PowerShell süreci
├── src/preload/       arayüz ile ana süreç arasındaki güvenli köprü (window.eksi)
└── src/renderer/src/  React arayüzü
    ├── useTracker.ts  her saniye karar ver → heartbeat → oturumu akıt → alarm
    ├── settings.ts    yasaklı listeler ve "ne yapıyor?" kuralları
    ├── time.ts        süre biçimleri, sunucu oturumundan canlı toplam
    └── screens/       Login, Username, Timer, Groups, SettingsScreen
```

## Test durumu
Arayüz, gerçek v2 şemasının yüklü olduğu yerel bir PostgreSQL'e bağlanan sahte bir Supabase ile tarayıcıda uçtan uca test edildi. 11 senaryo geçti: giriş ve yanlış kod, çalışma, tarayıcıda TikTok, oyun (boştayken bile), boşta durma, mola, ikinci cihazdan dikkat dağıtma, grup kurma/katılma/tablo, "programı yasakla", oturumu bitirme ve geçmiş.

**Henüz test edilmedi** (gerçek Windows'ta ilk denemede bakılacak): öndeki programı okuyan PowerShell kısmı, sistem tepsisi, Windows bildirimleri, açılışta başlama.

## Sıradaki
- Chrome eklentisini yeni hesaba bağlamak (YouTube ders videosu ayrımı, 10 sn kuralı)
- Kurulum dosyası (electron-builder) ve otomatik güncelleme
- Kamera (MediaPipe): masada mısın → kalibrasyon → telefon ve kafa açısı
