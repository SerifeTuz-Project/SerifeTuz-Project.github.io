# Rakip analizi otomasyonu: Make kurulum rehberi

Akış: Form → Webhook → Iterator → Apify (profil + gönderiler) → Hesaplama → Aggregator → Yapay zekâ → Google Docs → PDF → Gmail

Hazır parçalar:

- Formül testi: Google Sheets'te "Rakip içerik analizi - formül testi"
- Rapor şablonu: Google Docs'ta "Rakip içerik raporu - şablon"
- Hesaplama kodu: bu klasördeki `hesaplama.js`

---

## 1. Adım sonuçları (Apify testi, 7 Aralık 2026, @glossier)

| Kontrol | Sonuç | Alan adı |
|---|---|---|
| Beğeni | Var | `likesCount` (beğeniler gizliyse -1 gelir, kod bunu 0 sayar) |
| Yorum | Var | `commentsCount` |
| İzlenme | Sadece Reels'te | `videoPlayCount` |
| Paylaşım tarihi | Var | `timestamp` |
| Etiketlenen hesaplar | Var, 30 gönderinin 17'sinde | `taggedUsers[].username` |
| Ortak gönderi (collab) | Var | `coauthorProducers[].username` |
| Açıklamada bahsedilen | Var | `mentions[]` |
| Ücretli işbirliği etiketi | Var (bu hesapta hep false) | `paidPartnership` |
| Paylaşım sayısı | Yok | Ayrı Reel Scraper'da, gönderi başına +$0,007 |
| Takipçi | Var (Profile Scraper) | `followersCount` |

### Maliyet (Apify ücretsiz plan fiyatları)

| Kalem | Birim fiyat | 30 gönderi | 50 gönderi |
|---|---|---|---|
| Instagram Scraper (gönderi başına) | $0,0027 | $0,081 | $0,135 |
| Instagram Profile Scraper (profil başına) | $0,0026 | $0,003 | $0,003 |
| **1 rakip** | | **$0,084** | **$0,138** |
| **5 rakip (1 rapor)** | | **$0,42** | **$0,69** |

Apify'ın ücretsiz planındaki aylık $5 kredi, 30 gönderiyle yaklaşık 11 rapor eder. Ücretli planlarda gönderi başı fiyat düşer ($0,0023'ten $0,0005'e kadar).

Test çalıştırması 25 saniye sürdü. Make'te senkron çalıştırma rahatça yeter.

---

## 2. Adım: "Tutan içerik" kuralı

- Etkileşim oranı = (beğeni + yorum) / takipçi
- İzlenme oranı (sadece Reels) = izlenme / takipçi
- Her gönderinin skoru = kendi oranının hesabın ortalamasına bölümü. Reels'te etkileşim ve izlenme skorlarından büyük olan alınır.
- Skor ≥ 1,5 ise tutan içerik. Bunlar skora göre sıralanır, ilk 5'i rapora girer.
- Etiketlenen, ortak ya da bahsedilen hesap varsa veya ücretli işbirliği işaretliyse gönderi işbirliğidir. Tutan işbirliği = tutan içerik + işbirliği.

**Sheets testinden çıkanlar:**

1. Reels'in etkileşim oranı carousel'lerden belirgin şekilde düşük (glossier'de ~%0,04'e karşı ~%0,15). Sadece etkileşime baksaydık hiçbir Reels tutmazdı. İzlenme oranının da ayrıca hesaplanmasının sebebi bu.
2. Bugün paylaşılmış bir Reels ortalamanın 0,15 katında kaldı, çünkü henüz izlenme toplamadı. Kod bu yüzden 48 saatten yeni gönderileri ve sabitlenmiş gönderileri hesaba katmıyor (`minAgeHours`).
3. Sonuç: 30 gönderiden 6 tutan içerik, 16 işbirliğinden 3 tutan işbirliği. 48 saat filtresiyle 28 gönderiden 5 tutan içerik ve 2 tutan işbirliği kalıyor.

---

## 3. Adım: Make akışı, kutucuk kutucuk

### 0. Form

Form sayfası hazır: depodaki `rakip-analizi/index.html`. Sayfa e-postayı ve rakipleri kontrol ediyor: kullanıcı adı ya da profil linki kabul ediyor, en fazla 5 rakip alıyor, geçersiz adları reddediyor ve aynı tarayıcıdan 2 dakikada bir istek gönderilmesine izin veriyor. Bağlamak için Make'te aldığın webhook adresini dosyadaki `WEBHOOK_URL` satırına yapıştırman yeterli. Adres boşken sayfa demo modunda çalışır ve hiçbir yere bir şey göndermez.

Sayfanın webhook'a gönderdiği alanlar (form kodlu, `application/x-www-form-urlencoded`):

| Alan | Örnek | Not |
|---|---|---|
| `email` | `ornek@firma.com` | |
| `competitors` | `glossier,rarebeauty,fentybeauty` | Temizlenmiş, küçük harf, `@` yok, virgülle ayrılmış |
| `website` | boş | Bot tuzağı. Gerçek kullanıcıda hep boştur |
| `requestedAt` | `2026-12-07T20:04:00.766Z` | İsteğin zamanı |

Tally ya da Typeform kullanmak istersen ikisi de webhook'a doğrudan gönderim yapabiliyor. O durumda alanları 1. kutucukta bu adlara eşlersin.

### 1. Webhooks › Custom webhook

- Yeni webhook oluştur, adresini `rakip-analizi/index.html` içindeki `WEBHOOK_URL`'ye yapıştır.
- "Redetermine data structure"a bas, formu bir kez gerçek bir e-posta ve tek rakiple doldur.
- Webhook ile sonraki modül arasındaki bağlantıya bir **filtre** koy: `website` boş olsun **ve** `email` `@` içersin. Botlardan gelen istekler burada durur ve Apify kredisi harcamaz.
- Arkasına bir **Tools › Set variable** ekle:
  - Ad: `rakipler`
  - Değer: `{{slice(split(replace(replace(lower(1.competitors); "@"; ""); " "; ""); ","); 0; 5)}}`
  - Sayfa listeyi zaten temizliyor. Bu adım, webhook adresini bulup doğrudan istek atan birine karşı ikinci bir önlem: en fazla 5 rakip geçer.

### 2. Flow Control › Iterator

- Array: `rakipler`
- Bundan sonraki her modül her rakip için bir kez çalışır.

### 3. Apify (her rakip için iki çağrı)

Make'te Apify bağlantısını Apify API token'ınla kur (Apify Console › Settings › API & Integrations). Token'ı hiçbir zaman URL'ye yazma, bağlantı içinde kalsın.

**3a. Apify › Run an Actor (takipçi)**

- Actor: `apify/instagram-profile-scraper`
- Run synchronously: Yes
- Input JSON: `{"usernames": ["{{2.value}}"]}`

**3b. Apify › Get Dataset Items**

- Dataset ID: 3a'nın `defaultDatasetId`'si
- Limit: 1
- Kullanılacak alan: `followersCount`

**3c. Apify › Run an Actor (gönderiler)**

- Actor: `apify/instagram-scraper`
- Run synchronously: Yes
- Input JSON:

```json
{
  "directUrls": ["https://www.instagram.com/{{2.value}}/"],
  "resultsType": "posts",
  "resultsLimit": 30,
  "addParentData": false
}
```

**3d. Apify › Get Dataset Items**

- Dataset ID: 3c'nin `defaultDatasetId`'si
- Limit: 50
- Fields (gereksiz veriyi taşımamak için): `shortCode,url,type,timestamp,caption,likesCount,commentsCount,videoPlayCount,isPinned,paidPartnership,taggedUsers,coauthorProducers,mentions`
- 3d her gönderiyi ayrı paket olarak verirse arkasına bir **Array aggregator** koy (Source module: 3d) ve gönderileri tek diziye topla.

### 4. Hesaplama ve filtre

**Tercih edilen yol: Make Code modülü (JavaScript)**

- `hesaplama.js` dosyasının tamamını yapıştır, en sona `return analyze(input);` satırını ekle.
- Girdiler:
  - `posts`: 3d'nin (ya da arkasındaki aggregator'ın) dizisi
  - `followers`: 3b'nin `followersCount`'u
  - `username`: `{{2.value}}`
  - `threshold`: `1.5`
  - `maxPosts`: `5`
  - `minAgeHours`: `48`
- Çıktı her rakip için tek bir paket: ortalamalar, `topPosts` (en iyi 5 tutan içerik), `topCollabs` (tutan işbirlikleri).

**Kodsuz yol (planında Code modülü yoksa):**

1. Numeric aggregator: etkileşim oranlarının ortalaması (`(likesCount + commentsCount) / followersCount`).
2. Iterator ile gönderileri yeniden aç.
3. Filtre: `(likes + comments) / takipçi >= ortalama * 1.5` ya da `izlenme / takipçi >= izlenme ortalaması * 1.5`.
4. Array aggregator ile topla.

Bu yol her rakip için 3-4 modül daha ekler ve işlem (operation) sayısını gönderi sayısıyla çarpar. Code modülü tek işlemdir.

### 5. Flow Control › Array aggregator

- Source module: 2 (Iterator)
- Toplanacak alan: 4. kutucuğun çıktısının tamamı
- Sonuç: bütün rakiplerin sonuçları tek dizide. Arkasına **JSON › Create JSON** koyup diziyi metne çevir, yapay zekâya bu metni göndereceksin.

### 6. Yapay zekâ (Anthropic Claude ya da OpenAI modülü)

- Model: listedeki güncel, orta boy model yeterli.
- Çıktıyı sabit yapıda alabilmek için arkasına **JSON › Parse JSON** ekle.

Sistem mesajı:

```text
Sen bir sosyal medya stratejistisin. Sana bir markanın rakiplerinin Instagram verileri JSON olarak verilecek.
Her rakip için "topPosts" ortalamanın en az 1,5 katı performans gösteren gönderilerdir, "topCollabs" bunların içindeki işbirlikleridir.
"score" gönderinin hesabın ortalamasına göre kaç kat performans gösterdiğidir.
Yalnızca verideki bilgilere dayan. Veride olmayan bir sayı, sonuç ya da hesap uydurma.
Türkçe, sade ve somut yaz. Her yorumu bir gönderiye ya da sayıya bağla.
Yanıtı yalnızca şu anahtarları olan geçerli bir JSON olarak ver, başka hiçbir şey yazma:
{"genel_ozet": "...", "rakip_detaylari": "...", "isbirlikleri": "..."}
```

Kullanıcı mesajı:

```text
Rakip verileri:
{{5. kutucuktaki JSON metni}}

1) genel_ozet: Rakiplerde ortak olarak tutan içerik türleri, formatlar ve temalar. Markanın deneyebileceği 3-5 somut fikir. En fazla 200 kelime.
2) rakip_detaylari: Her rakip için ayrı bir paragraf. Ortalama etkileşim ve izlenme oranı, tutan gönderiler (tür, tarih, skor, link) ve her biri için "neden tuttu" yorumu (açıklama metni, format ve işbirliğinden yola çıkarak).
3) isbirlikleri: Her tutan işbirliği için hesap adı, gönderi linki, skor ve bu işbirliğinin neden iyi çalıştığına dair bir cümle. Tutan işbirliği yoksa bunu açıkça yaz.
Paragraflar arasında boş satır bırak.
```

### 7. Google Docs › Create a Document from a Template

- Template: "Rakip içerik raporu - şablon"
- Yeni belge adı: `Rakip raporu - {{formatDate(now; "DD.MM.YYYY")}}`
- Yer tutucular:
  - `tarih` = `{{formatDate(now; "DD.MM.YYYY")}}`
  - `rakipler` = `{{join(rakipler; ", ")}}`
  - `genel_ozet`, `rakip_detaylari`, `isbirlikleri` = 6. kutucuğun Parse JSON çıktısındaki aynı adlı alanlar

Arkasına **Google Drive › Download a File** ekle:

- File ID: yeni belgenin ID'si
- Convert Google Documents files to: PDF

### 8. Gmail › Send an email

- To: `{{1.email}}`
- Subject: `Rakip içerik raporunuz hazır`
- Content: kısa bir açıklama ve teşekkür
- Attachments: 7. kutucuktaki Download a File'ın çıktısı (dosya adı `Rakip-raporu.pdf`)

---

## Hata yönetimi (yayına almadan önce)

- **3a/3c'ye "Break" hata yöneticisi ekle** (3 deneme, 1 dakika arayla). Instagram ara sıra boş sonuç döndürüyor.
- **Gizli ya da yanlış hesap:** 3b'den `followersCount` gelmezse kod `error` döndürür. 6. kutucuktaki yapay zekâ bu rakibi "veri alınamadı" diye yazar.
- **5'ten fazla rakip:** 1. kutucuktaki `slice(...; 0; 5)` ilk 5'i alır. Bu aynı zamanda maliyeti sınırlar.
- **Kötüye kullanım:** Webhook adresi sayfanın kaynağında görünür, yani bulan herkes istek atabilir. Bot tuzağı filtresi ve 5 rakip sınırı ilk önlem. Ek olarak Apify Console › Billing'de aylık harcama sınırı koy (örneğin $10). Sınır dolarsa Apify yeni çalıştırmayı reddeder, fatura büyümez.
- **Make senaryo süresi:** 5 rakip × ~30 sn Apify + yapay zekâ ≈ 3-4 dakika. Ücretli planların 40 dakikalık sınırının çok altında, ama ücretsiz plandaki 5 dakikalık sınıra yakın. Ücretsiz planda kalacaksan önce 3 rakiple dene ya da `resultsLimit` değerini 20'ye indir.

## İşlem (operation) tahmini, 5 rakipli bir rapor

| Kutucuk | İşlem |
|---|---|
| Webhook + Set variable + Iterator | 3 |
| Apify (4 modül × 5 rakip) | 20 |
| Array aggregator (gönderiler, 5 rakip) | 5 |
| Code (5 rakip) | 5 |
| Aggregator + Create JSON | 2 |
| Yapay zekâ + Parse JSON | 2 |
| Docs + Drive + Gmail | 3 |
| **Toplam** | **~40** |

Make'in ücretsiz planı ayda 1.000 işlem veriyor. Bu da yaklaşık 25 rapor eder; o noktada sınırlayan Apify kredisi olur (~11 rapor).
