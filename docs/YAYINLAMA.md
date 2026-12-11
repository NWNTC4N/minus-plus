# Minus+ nasıl yayınlanır

## Bir kez yapılacaklar

1. GitHub'da **herkese açık** bir depo aç (ör. `minus-plus`). Depo herkese açık olmalı: hem Mac derlemesi
   ücretsiz olsun diye, hem de arkadaşların ve güncelleme denetimi sürüm dosyalarını indirebilsin diye.
   Depoda gizli anahtar yok; `config.ts`'deki Supabase anahtarı zaten herkese açık olacak şekilde tasarlandı
   (veriyi RLS kuralları koruyor). Gemini anahtarı Supabase'in kendi "secrets" bölümünde durur, depoda değil.
2. Bu klasörü depoya gönder:
   ```powershell
   cd C:\Users\ahmet\dev\eksi-saat
   git init -b main
   git add .
   git commit -m "Minus+ ilk sürüm"
   git remote add origin https://github.com/KULLANICI_ADIN/minus-plus.git
   git push -u origin main
   ```
3. GitHub'da depo → **Settings → Pages → Source: GitHub Actions** seç. İndirme sayfası
   `https://KULLANICI_ADIN.github.io/minus-plus/` adresinde açılır.
4. Supabase: `supabase/v2/call_realtime.sql` çalıştırılmış olmalı (görüntülü oda için), giriş e-postaları
   için özel SMTP ayarlanmış olmalı (Authentication → Emails → SMTP).

## Her yeni sürümde

1. `app/package.json`'daki `"version"`ı artır (ör. `0.1.0` → `0.2.0`).
2. Değişiklikleri gönder, sonra aynı numarayla etiket gönder:
   ```powershell
   git commit -am "0.2.0"
   git push
   git tag v0.2.0
   git push origin v0.2.0
   ```
3. GitHub → **Actions** sekmesinde "Sürüm yayınla" iş akışı Windows ve Mac kurulumlarını derler
   (10–15 dk) ve **Releases**'a yükler. İndirme sayfası en yeni sürümü kendiliğinden gösterir.
4. Kurulu Windows uygulamaları yeni sürümü arka planda indirir, "Yeni sürüm hazır" der.
   Mac uygulamaları "Yeni sürüm çıktı → İndir" der (Apple imzası olmadan macOS kendini güncellemeye izin vermiyor).

## Yerelde deneme

```powershell
cd C:\Users\ahmet\dev\eksi-saat\app
npm run dist:win
```
Kurulum dosyası `app\release\Minus-Plus-Setup-<sürüm>.exe` olarak çıkar. Bu yerel dosya güncelleme denetimi
yapmaz; güncellemeler sadece GitHub'da derlenen sürümlerde çalışır.
