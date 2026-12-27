# Odak Uçuşu

Haritada bir kalkış noktası ve varış seçerek odak oturumu planlayan statik PWA. GitHub Pages üzerinde bir alt dizinden çalışır. Derleme, paket kurulumu ve GitHub Actions gerektirmez.

**Uyduyu açmak için** yayınlamadan önce [js/config.js](./js/config.js) içindeki yer tutucuyu ArcGIS Location Platform tarayıcı API anahtarınızla değiştirin. Başka bir dosyaya anahtar yazmayın. Yer tutucuyla da uygulama çalışır ve yerel Natural Earth haritasını gösterir.

Bu statik sitede tarayıcı anahtarı ziyaretçiler tarafından görülebilir. Yalnızca istemciye uygun, yetki ve yönlendiren kısıtlamalı bir anahtar kullanın. Uygulama sırrı veya kişisel oturum belirteci kullanmayın. `https://the-awci.github.io` kısıtlaması, tarayıcının gönderdiği yönlendiren alanıyla eşleşmelidir. Aynı alanın diğer proje yolları da bu kapsama girebilir. Yerel sunucu bu alana dahil değildir. Anahtarı, yetkileri, kullanım kotasını ve ücretleri ArcGIS hesabınızdan yönetin.

## GitHub Pages'e yükleme

1. Eski sürümü kullanıyorsanız önce Pasaport → Geçmiş üzerinden JSON yedeği alın. Eski dosyaları Git geçmişinde saklayabilirsiniz.
2. ZIP'in **içindekileri** yayınlanan dalın köküne koyun. Kök dizinde `index.html` ve `sw.js` bulunmalı. İkinci bir `focus-plane-try` klasörü oluşturmayın. Yeni `js/` modülleri eski kök `app.js` ve `airports.js` dosyalarının yerini alır. Eski kopyaları yayında bırakmayın. `.nojekyll` dosyasını da gönderin.
3. GitHub → Settings → Pages → Deploy from a branch altında ilgili dalı ve `/(root)` dizinini seçin. Beklenen adres [the-awci.github.io/focus-plane-try/](https://the-awci.github.io/focus-plane-try/).
4. HTTPS üzerinden çevrimiçi bir kez açıp Service Worker kurulumunun tamamlanmasına izin verin. Eski sürüm açıksa bütün uygulama sekmelerini kapatıp tekrar açın. Chromium tabanlı tarayıcılarda adres çubuğu veya tarayıcı menüsünden yükleyin. iPhone ve iPad'de Safari → Paylaş → Ana Ekrana Ekle yolunu kullanın. Kurulan uygulamayı bağlantı varken bir kez açın, ardından uçak modunda kapatıp yeniden açarak sınayın.

Yerel deneme için proje klasörünün üst dizininde çalıştırın.

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

[http://127.0.0.1:4173/focus-plane-try/](http://127.0.0.1:4173/focus-plane-try/) adresini açın. Dosyayı doğrudan `file://` ile açmak ES modülleri ve Service Worker için uygun değildir.

## Ayarlar → Harita Görünümü

- **Otomatik** ilk tercihtir. Çevrimiçiyken geçerli anahtarla World Imagery denenir. Anahtar, bağlantı, yetki veya servis sorunu olduğunda yerel vektör harita görünür. Bağlantı geri geldiğinde uydu yeniden denenir.
- **Uydu (Çevrimiçi)** tarayıcının çevrimdışı sinyalini yok sayarak gerçek istek gönderir. Sunucuya erişilemezse vektör harita kullanılabilir durumda kalır.
- **Vektör (Çevrimdışı)** hiçbir ArcGIS isteği başlatmaz. Manuel uydu denemesi için önce Otomatik veya Uydu moduna geçin.
- **Uyduyu Yeniden Dene** etkin istekleri, hata sayacını ve geçici karo katmanını sıfırlar. Sayfayı yenilemeden, bağlantı sinyalini beklemeden tekrar dener. Mod tercihi değişmez.

Durum satırı etkin katmanı ve varsa geçiş nedenini gösterir. Kod 403 erişim veya yönlendiren kısıtına, 498/499 geçersiz ya da eksik belirtece, 429 istek sınırına işaret eder. Tarayıcı yanıt kodunu gizlediğinde genel ağ veya CORS hatası gösterilir. İstek süresi 9 saniyedir. Üç ardışık geçici hata, aynı karonun ikinci kez yüklenememesi, zaman aşımı veya kesin yetki hatası yerel haritaya geçişi tetikler.

İki altlık aynı Leaflet kamerasını ve Web Mercator projeksiyonunu kullanır. Yerel harita uydu yüklenirken altta kalır. Uçak, havalimanı noktaları, rota, keşif sisi ve 7.583 yer adının konumlandırılması ortak kalır. Uydu ayrıntısı bölgeye ve görüntünün kaynak çözünürlüğüne bağlıdır. Seçilen mod cihazdaki ayarlarda ve ayar yedeğinde saklanır. API anahtarı bu kayıtlara yazılmaz.

## Çevrimdışı harita ve güncelleme

Manifestin `id`, `scope` ve `start_url` alanları `./` değerindedir. HTML dosyasındaki manifest yolu `./manifest.json`, Service Worker yolu `./sw.js` ve kayıt kapsamı `./` olarak ayarlıdır. Yayın adresinde bunların hepsi `/focus-plane-try/` altında kalır. Kısayolların sorgu parametreleri çevrimdışıyken de korunur.

`sw.js`, çalışmak için gereken yerel dosyaları kendi kapsamındaki sürümlü önbelleğe tek işlemde alır. Yeni paket tamamen inmeden eski paketi değiştirmez. Yeni paket hazır olduğunda Service Worker beklemeden etkinleşir. Eski ekran açıksa yeni arayüzü görmek için sekmeyi bir kez yeniden açın. Sonradan yalnızca `js/config.js` değişse bile tüm kurulumların yeni dosyayı alması için `sw.js` içindeki `version` değerini de artırın. Yeni çalışma zamanı dosyalarını `assets` listesine ekleyin. **Önbelleği Yenile** bu uygulamanın paketini yeniler. Tarayıcı depolama alanını silerse yeniden bağlantı gerekir.

Ayarlar → **Ülke ve şehir adları** veya uçuş ekranında **Aa** adları açıp kapatır. Mevcut kullanıcı tercihleri saklanır. Vektör görünümünde kesik sınırlar yerel haritaya aittir. Natural Earth verisi genelleştirilmiştir. Uydu görüntüsü ve dış servis yanıtları çevrimdışı pakete alınmaz.

## Dosya düzeni

```text
.
├── .nojekyll
├── index.html
├── styles.css
├── icon.svg
├── manifest.json
├── sw.js
├── icons/
│   ├── icon-180.png
│   ├── icon-192.png
│   └── icon-512.png
├── js/
│   ├── app.js
│   ├── airports.js
│   ├── backup.js
│   ├── basemap.js
│   ├── camera.js
│   ├── config.js
│   ├── fog.js
│   ├── imagery.js
│   └── reference.js
├── data/
│   ├── airports.json
│   ├── geography.json
│   └── labels.json
├── vendor/
│   ├── leaflet.js
│   ├── leaflet.css
│   └── leaflet-LICENSE.txt
├── scripts/
│   ├── airports.py
│   ├── icons.py
│   └── labels.py
├── README.md
├── LICENSE.txt
└── THIRD_PARTY_NOTICES.md
```

## Uçuş performansı

Leaflet 1.9.4 yerel dağıtıldı. Mevcut rota, kadran ve dokunma etkileşimlerini koruyarak WebGL gereksinimini önlüyor. MapLibre GL JS ile eğik kamera ve doğal yön dönüşü mümkün. Geçiş halinde stili, WebGL uyumluluğunu, işçi süreçlerini, harita işaretçilerini ve özel sis çizimini yeniden sınamak gerekir. Bu sürüm 2B kalır. Cihaz, ağ ve tarayıcıya bağlı FPS için sabit 60 garantisi yoktur.

- Konum, oturumun gerçek başlangıç ve duraklatma zamanlarından her `requestAnimationFrame` çağrısında büyük çember boyunca hesaplanır. Metinler saniye değiştiğinde veya doğrudan bir kontrol kullanıldığında güncellenir. Gizli sekmeden dönünce süre yeniden hesaplanır.
- Kamera kesirli piksel hareketini CSS ile gösterir. 36 piksel eşik aşılınca Leaflet koordinatları aynı karede hizalanır. Harita yönünde gerekli dikdörtgen ekran ölçüsü ve açıdan hesaplanır. Harita ve etiketler aynı kamera dönüşümünü kullanır.
- Web Mercator koordinatları hazır dosyadan bir kez çözülür. İçinde bulunulan görünüm ve çevresindeki pay kadar alan tek bir SVG üzerinde çizilir. Yakınlaştırma veya bu alanın dışına yaklaşma durumunda geometri yeniden kesilir. Açık deniz ve kara dolguları, kıyı çizgileri, ülke sınırları ve keşif maskesi vektöreldir.
- En fazla 95 havalimanı noktası kalıcı SVG daireleriyle gösterilir. Ekrandaki uçak, panel ve kodlar için yer ayrılır. Diğer etiketler sığmazsa gizlenir. Sis için görünür alan ve önceden hesaplanan geçmiş güzergâhları kullanılır.
- Uçuş yolu başta örneklenir. Çizgi parçaları en sık 120 ms aralıklarla yenilenir. Yakınlaştırma adımı 0,5, yapışma aralığı 0,25 ve görüntüleme sınırı 18'dir.

## Havalimanı kapsamı

27 Aralık 2026 tarihli OurAirports verisinden **3.213 meydan**, 224 ülke veya bölge kodu ve Türkiye'den **50 meydan** çıktı. Veri bir tarife garantisi veya uçuş emniyeti kaynağı değildir.

- `airports.csv` ve `runways.csv` sayısal kimlik ve meydan tanımlayıcısıyla birlikte eşleşir. Yalnızca `scheduled_service=yes`, büyük/orta/küçük havalimanı türü ve en az bir açık, açıkça sert kaplamalı piste sahip satır kabul edilir. Yalnız çim, toprak, çakıl, su, belirsiz yüzey veya kapalı pist kaydı yetmez. Ek bir çim pist, ayrı bir açık asfalt pisti geçersiz kılmaz.
- Eski listeden alınmış koordinat veya elle eklenmiş meydan yoktur. Önceki 15 üs ve 7 tarihi meydan ayrıca kimlik düzeyinde engellenir. Ad, anahtar kelime ve bağlantılardaki üs işaretleri de taranır. OurAirports işletmeci türünü kesin belirleyen bir alan sağlamaz. Tarihsel üs adı taşıyan sivil meydanlar da elenebilir. Örneğin Frankfurt (FRA) kaydında “Rhein-Main Air Base” geçer. İkili kullanımı metinde belirtilmemiş yerler kaçabilir.
- [DHMİ istatistik sayfası](https://www.dhmi.gov.tr/Sayfalar/Istatistikler.aspx) ve [Kasım 2026 sonu kümülatif yolcu tablosu](https://www.dhmi.gov.tr/Lists/Istatislikler/Attachments/445/YOLCU.pdf) ile karşılaştırıldı. **ONQ / LTAS Zonguldak Çaycuma** tarifeli ve açık `CONC` pistli. Türkiye'deki 51 tarifeli kaydın biri olan Balıkesir Merkez (BZI/LTBF) üs işareti ve yolcu tablosunda trafik bulunmaması nedeniyle elendi. Balıkesir Koca Seyit (EDO) dahildir.
- Siirt (SXZ/LTCL) ve Kocaeli Cengiz Topel (KCO/LTBQ) kümülatif yolcu verisinde yer alır. Aynı OurAirports kesitinde her ikisi de `scheduled_service=no` olduğu için pakete girmedi. KCO'nun ayrıca üs bağlantısı var. Kümülatif yolcu sayısı güncel tarifeli hizmeti tek başına kanıtlamaz. Bu nedenle tüm fiilî seferlerin eksiksizliği iddia edilmez.
- Türkiye denetim kümesi ve ONQ koşulu betikte bulunur. Gelecekte Türkiye kümesi değişirse betik dosyayı yazmadan durur. DHMİ ve yeni kaynakları inceleyip `EXPECTED_TR` kümesini güncelleyin.

CSV kaynaklarının bu kesitteki SHA-256 değerleri aşağıdadır.

```text
ee6189b7f993f706271d5b12b9b8fd867c5676bb1d9d33b992a04985a71e909a  airports.csv
1c3d2d12f96784f2efd2b749d8134af9f2a4142c908f68bf28ccc9bb9a3e2e7f  runways.csv
```

## İsteğe bağlı yeniden üretim

Dosyalar hazır gelir. Yalnız bakım için proje kökünde Python 3.10 veya sonrası ile aşağıdaki komutlar kullanılabilir. Geliştirme ortamını GitHub Pages'e yüklemeyin.

```sh
python3 scripts/airports.py
# Aynı günün iki dosyası elinizdeyse alternatif komut
python3 scripts/airports.py --csv-dir ../ourairports
```

İkon betiği mevcut SVG'yi 180, 192 ve 512 pikselde, cihaz ölçeği 1 ile ayrı ayrı çizer. Sistemde `chromium` varsa onu, yoksa Playwright'ın indirdiği Chromium'u kullanır. Farklı tarayıcı sürümlerinde PNG kodlaması veya kenar yumuşatma değişebilir.

```sh
python3 -m pip install playwright
python3 -m playwright install chromium
python3 scripts/icons.py
```

Natural Earth haritası ve etiketlerini yeniden üretmek için aşağıdaki komutları çalıştırın. Yalnızca bu bakım işlemi kaynak ZIP dosyalarını internetten indirir. Betik `data/geography.json` ile `data/labels.json` dosyalarını yazar.

```sh
python3 -m pip install pyshp==3.2.0
python3 scripts/labels.py
```

Geometri dosyası üç çizim grubu içerir. `land` kara halkalarını, `lakes` göl halkalarını ve `borders` sınır çizgilerini tutar. Her kayıtta nokta sayısı ve koordinat dizisi bulunur. İlk nokta mutlak, devamı önceki noktaya göre farktır. Her karakter 5 veri biti ile bir devam biti taşır. Koordinat ölçeği `units` alanındadır. Kaynak sürümleri ve izinler [kaynak bildiriminde](./THIRD_PARTY_NOTICES.md) listelenmiştir.

## Yerel geçmiş ve yedekler

Eski v4 ve v3 kayıtları okunur. Yeni listedeki varışlara ait mühürler ve kayıtlı uçuş geçmişi korunur. Listeden çıkmış meydanların geçmiş uçuş notları silinmez, ancak bu meydanlar yeni seçimlerde ve keşif sayacında görünmez. Uçuşun iki ucundan biri artık geçersizse uçuş sürdürülemez. Kalkış noktası da geçersizse yeniden seçilir.

Geçmiş varsa ilk kullanım veya son dışa aktarmadan 14 gün sonra ana ekranda yedek kartı görünür. **3 gün sonra hatırlat** uyarıyı erteler. Ayarlar veya Pasaport'tan da dışa aktarılabilir. JSON dosyası geçmişi, notları, mühürleri, kalkış noktasını, tercihleri ve etiketleri içerir. Dışa aktarma ana ekrandan yapılır ve devam eden bir uçuşu taşımaz. İçe aktarma mevcut geçmişi değiştirir.

Tarayıcı indirme isteğinin başlatıldığını bildirir. Dosyanın diske kaydedildiğini doğrulayamaz. Uygulama tarayıcının verileri hangi gün sileceğini de bilemez. Yedek dosyasını ayrıca saklayın. Tarayıcı veya işletim sistemi verileri temizlerse çevrimdışı paket de yeniden indirilmelidir.

## Hibrit sürümün temel kontrolleri

- JavaScript sözdizimi, yerel modül yolları, manifest, 25 yerel önbellek adresi ve ZIP içeriği kontrol edildi. Önceki vektör sürümünden silinmesi gereken bir dosya yoktur.
- Yetkisiz deneme belirteciyle resmî World Imagery servisinin üst veri ve karo adresleri ArcGIS 498 hatası döndürdü. Gerçek API anahtarı kullanılmadı.
- Node.js ile eksik anahtar, yer tutucu, 498 ve 403 yanıtları, üç mod, bağlantı olayları, yeniden deneme, zaman aşımı ve ardışık karo hataları denetlendi. Başarılı servis yanıtı ve görüntü çözme adımı taklit edildi. Service Worker mantığında dış istekler önbelleğe ulaşmadı.
- Paketteki Leaflet EPSG:3857 projeksiyonu ile World Imagery döşeme sistemi ONQ, KFS, IST ve JFK noktalarında 2, 6,25, 8, 10, 12, 14 ve 18 yakınlaştırmalarında sayısal olarak karşılaştırıldı. En büyük fark 0,01 pikselin altında kaldı.
- Önceki etiket yerleşimi, kadran seçimi ve uçuş hesabı korundu. Bu sürümde tarayıcı, fiziksel cihaz, ekran görüntüsü, 103 görsel yerleşim denemesi veya geçerli anahtarla canlı uydu testi yapılmadı.
