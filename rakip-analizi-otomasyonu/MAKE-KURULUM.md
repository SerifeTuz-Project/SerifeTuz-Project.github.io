# Rakip analizi otomasyonu: Make kurulum rehberi

Akış: Form → onay e-postası → onay sayfası → Iterator → Apify (profil + gönderiler) → Hesaplama → Aggregator → Yapay zekâ → Google Docs → PDF → Gmail

Hazır parçalar:

- Formül testi: Google Sheets'te "Rakip içerik analizi - formül testi"
- Rapor şablonu: Google Docs'ta "Rakip içerik raporu - şablon"
- Hesaplama kodu: bu klasördeki `hesaplama.js`
- Sayfalar: `rakip-analizi/index.html` (form), `onay.html` (e-posta onayı), `gizlilik.html` (aydınlatma metni, yayına almadan önce sarı alanları doldur)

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

Akış iki senaryodan oluşur:

- **A. Rapor isteği:** formdan gelen isteği kaydeder ve kullanıcıya onay bağlantısı gönderir. Apify ya da yapay zekâya hiç dokunmaz, bu yüzden maliyeti yok denecek kadar azdır.
- **B. Rapor onayı:** kullanıcı onay sayfasındaki butona basınca çalışır. Bağlantıyı kontrol eder, Matchfluence onayını kaydeder ve raporu hazırlar (aşağıdaki 2-8. kutucuklar).

Onay e-postasındaki bağlantı Make'e değil, `onay.html` sayfasına gider. Rapor ancak o sayfadaki butona basılınca başlar. Bunun sebebi, Outlook gibi kurumsal e-posta sistemlerinin bağlantıları güvenlik taraması için kendiliğinden açması: bağlantı doğrudan Make'e gitseydi raporlar kimse onaylamadan hazırlanırdı.

### Önce: iki Data store oluştur (Make › Data stores)

**`rapor_istekleri`** (anahtar: onay kodu)

| Alan | Tür |
|---|---|
| `email` | Text |
| `competitors` | Text |
| `marketingConsent` | Text (`evet` / `hayir`) |
| `consentVersion` | Text |
| `status` | Text (`pending` / `confirmed`) |
| `createdAt` | Date |
| `confirmedAt` | Date |

**`sayaclar`** (anahtar: sayaç adı)

| Alan | Tür |
|---|---|
| `count` | Number |

`sayaclar` iki tür kayıt tutar: `eposta:ornek@firma.com:2026-12-07` (bir adrese o gün kaç onay e-postası gittiği) ve `gun:2026-12-07` (o gün kaç rapor hazırlandığı).

Bir de Google Sheets'te **"Matchfluence aboneleri"** adında bir tablo aç. Sütunlar: `email`, `onay_tarihi`, `onay_metni_surumu`, `kaynak`, `durum`.

---

### Senaryo A: Rapor isteği

**A1. Webhooks › Custom webhook**

- Adresini `rakip-analizi/index.html` içindeki `WEBHOOK_URL` satırına yapıştır.
- Senaryo ayarlarında (alt çubuktaki dişli simgesi, "Scenario settings") **Sequential processing**'i aç.
- "Redetermine data structure"a bas, formu bir kez gerçek bir e-postayla doldur.

Sayfanın gönderdiği alanlar (form kodlu):

| Alan | Örnek | Not |
|---|---|---|
| `email` | `ornek@firma.com` | |
| `competitors` | `glossier,rarebeauty` | Temizlenmiş, küçük harf, `@` yok, virgülle ayrılmış |
| `marketingConsent` | `evet` / `hayir` | Matchfluence e-postaları için isteğe bağlı onay |
| `consentVersion` | `2026-12-07` | Onay metninin sürümü |
| `website` | boş | Bot tuzağı. Gerçek kullanıcıda hep boştur |
| `requestedAt` | `2026-12-07T20:04:00.766Z` | |

**Filtre (A1 → A2):** `website` boş **ve** `email` `@` içeriyor.

**A2. Data store › Get a record** (`sayaclar`)

- Key: `eposta:{{lower(trim(1.email))}}:{{formatDate(now; "YYYY-MM-DD")}}`

**Filtre (A2 → A3):** `{{ifempty(2.count; 0)}}` < `3`. Aynı adrese günde en fazla 3 onay e-postası gider; biri başkasının adresine e-posta yağdıramaz.

**A3. Data store › Add/replace a record** (`sayaclar`)

- Key: A2'deki ile aynı
- `count`: `{{ifempty(2.count; 0) + 1}}`

**A4. Tools › Set variable**

- Ad: `token`
- Değer: `{{uuid}}`

**A5. Data store › Add/replace a record** (`rapor_istekleri`)

- Key: `{{token}}`
- `email`: `{{lower(trim(1.email))}}`
- `competitors`: `{{join(slice(split(replace(lower(1.competitors); " "; ""); ","); 0; 5); ",")}}` (sayfayı atlayıp doğrudan istek atana karşı yine en fazla 5 rakip)
- `marketingConsent`: `{{if(1.marketingConsent = "evet"; "evet"; "hayir")}}`
- `consentVersion`: `{{1.consentVersion}}`
- `status`: `pending`
- `createdAt`: `{{now}}`

**A6. Gmail › Send an email** (Make'in güncel "Gmail" uygulamasını seç, "Gmail (Legacy)" kişisel @gmail.com hesabı için Google Cloud kurulumu ister)

- To: `{{lower(trim(1.email))}}`
- Subject: `Rakip içerik raporu talebini onayla`
- Content (HTML):

```html
<p>Merhaba,</p>
<p>Rakip içerik raporu için bir talep aldık. Raporu hazırlamaya başlamamız için aşağıdaki bağlantıya tıklayıp talebi onayla:</p>
<p><a href="https://serifetuz-project.github.io/rakip-analizi/onay.html?t={{token}}">Talebi onayla</a></p>
<p>Bağlantı 24 saat geçerli. Bu talebi sen yapmadıysan bu e-postayı görmezden gelebilirsin; onaylanmayan talepler işlenmez.</p>
```

---

### Senaryo B: Rapor onayı

**B1. Webhooks › Custom webhook**

- Adresini `rakip-analizi/onay.html` içindeki `CONFIRM_WEBHOOK_URL` satırına yapıştır.
- Senaryo ayarlarında **Sequential processing**'i aç. Böylece aynı bağlantıya iki kez hızlıca basılsa bile rapor bir kez hazırlanır.
- Gelen alanlar: `token`, `confirmedAt`.

**B2. Data store › Get a record** (`rapor_istekleri`), Key: `{{1.token}}`

**B3. Data store › Get a record** (`sayaclar`), Key: `gun:{{formatDate(now; "YYYY-MM-DD")}}`

**B4. Flow Control › Router**, dört yol. Make bir router'da filtresi geçen bütün yolları çalıştırır, bu yüzden filtreler birbirini dışlayacak şekilde yazıldı:

| Yol | Filtre | Yanıt (`status`) |
|---|---|---|
| 1. Geçerli | `2.status` = `pending` **ve** `2.createdAt` ≥ `{{addHours(now; -24)}}` **ve** `{{ifempty(3.count; 0)}}` < `20` | `ok` |
| 2. Kullanılmış | `2.status` = `confirmed` | `used` |
| 3. Kota dolu | `2.status` = `pending` **ve** `2.createdAt` ≥ `{{addHours(now; -24)}}` **ve** `{{ifempty(3.count; 0)}}` ≥ `20` | `quota` |
| 4. Diğer (fallback yolu olarak işaretle) | yok | `invalid` |

Her yolun başına bir **Webhooks › Webhook response** koy:

- Status: `200`
- Body: `{"status":"ok"}` (yola göre `used`, `quota`, `invalid`)
- Custom headers:
  - `Content-Type`: `application/json`
  - `Access-Control-Allow-Origin`: `https://serifetuz-project.github.io`

Bu başlık sayesinde onay sayfası yanıtı okuyup kullanıcıya doğru mesajı gösterebilir ("zaten onaylanmış", "bugünlük kapasite doldu" gibi). Başlık eksik olsa da akış çalışır, sayfa yalnızca genel bir "onayın alındı" mesajı gösterir.

**Yol 1'de Webhook response'tan sonra, sırayla:**

**B5. Data store › Update a record** (`rapor_istekleri`): Key `{{1.token}}`, `status` = `confirmed`, `confirmedAt` = `{{now}}`

**B6. Data store › Add/replace a record** (`sayaclar`): Key `gun:{{formatDate(now; "YYYY-MM-DD")}}`, `count` = `{{ifempty(3.count; 0) + 1}}`

**B7. Matchfluence listesi.** Filtre: `2.marketingConsent` = `evet`. Ardından **Google Sheets › Add a row** ("Matchfluence aboneleri"):

- `email`: `{{2.email}}`
- `onay_tarihi`: `{{now}}`
- `onay_metni_surumu`: `{{2.consentVersion}}`
- `kaynak`: `rakip-analizi formu, e-posta doğrulamalı`
- `durum`: `aktif`

Bu satır, onayın kim tarafından, ne zaman ve hangi metinle verildiğinin kaydıdır. Silme; biri listeden ayrılırsa `durum`'u `ayrildi` yap.

B7 rapor akışını durdurmasın diye router'ın ayrı bir kolu olarak ya da **Ignore** hata yöneticisiyle kur.

**B8. Tools › Set variable**

- Ad: `rakipler`
- Değer: `{{split(2.competitors; ",")}}`

Buradan sonra aşağıdaki 2-8. kutucuklar gelir. Raporun gideceği adres her yerde `{{2.email}}` olur.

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

- To: `{{2.email}}` (B2'deki kayıttan)
- Subject: `Rakip içerik raporunuz hazır`
- Content: kısa bir açıklama ve teşekkür
- Attachments: 7. kutucuktaki Download a File'ın çıktısı (dosya adı `Rakip-raporu.pdf`)

---

## Hata yönetimi (yayına almadan önce)

- **3a/3c'ye "Break" hata yöneticisi ekle** (3 deneme, 1 dakika arayla). Instagram ara sıra boş sonuç döndürüyor.
- **Gizli ya da yanlış hesap:** 3b'den `followersCount` gelmezse kod `error` döndürür. 6. kutucuktaki yapay zekâ bu rakibi "veri alınamadı" diye yazar.
- **5'ten fazla rakip:** A5'teki `slice(...; 0; 5)` ilk 5'i alır. Bu aynı zamanda maliyeti sınırlar.
- **Kötüye kullanım:** Webhook adresleri sayfaların kaynağında görünür. Koruma katmanları:
  - E-posta doğrulaması: rapor yalnızca e-postasındaki bağlantıyı onaylayan kişi için hazırlanır.
  - Adres başına günde en fazla 3 onay e-postası (A2), günde en fazla 20 rapor (B4), rapor başına en fazla 5 rakip (A5).
  - Bot tuzağı filtresi (A1).
  - Apify Console › Billing'de aylık harcama sınırı (örneğin $10) ve yapay zekâ sağlayıcısında aylık bütçe sınırı. Sınır dolarsa yeni çalıştırmalar reddedilir, fatura büyümez.
- **Eski kayıtları temizleme:** Haftada bir çalışan küçük bir senaryo `rapor_istekleri`'nden 30 günden eski kayıtları silsin (Data store › Search records, `createdAt` < `{{addDays(now; -30)}}`, ardından Delete a record). Bu süre aydınlatma metnindeki saklama süresiyle aynı olmalı.
- **Make senaryo süresi:** 5 rakip × ~30 sn Apify + yapay zekâ ≈ 3-4 dakika. Ücretli planların 40 dakikalık sınırının çok altında, ama ücretsiz plandaki 5 dakikalık sınıra yakın. Ücretsiz planda kalacaksan önce 3 rakiple dene ya da `resultsLimit` değerini 20'ye indir.

## İşlem (operation) tahmini, 5 rakipli bir rapor

| Kutucuk | İşlem |
|---|---|
| Senaryo A: istek ve onay e-postası (6 modül) | 6 |
| Senaryo B: kontroller, yanıt, kayıtlar, Matchfluence satırı | 8 |
| Set variable + Iterator | 2 |
| Apify (4 modül × 5 rakip) | 20 |
| Array aggregator (gönderiler, 5 rakip) | 5 |
| Code (5 rakip) | 5 |
| Aggregator + Create JSON | 2 |
| Yapay zekâ + Parse JSON | 2 |
| Docs + Drive + Gmail | 3 |
| **Toplam** | **~53** |

Onaylanmayan bir talep sadece senaryo A'yı çalıştırır (6 işlem). Make'in ücretsiz planı ayda 1.000 işlem veriyor, bu da yaklaşık 18 rapor eder. O noktada sınırlayan Apify kredisi olur (~11 rapor).
