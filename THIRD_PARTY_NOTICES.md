# Odak Uçuşu • Kaynaklar ve kullanım koşulları

Denetim tarihi 27 Aralık 2026. Vektör harita, yer adları ve havalimanları yerel verilerdir. Uydu katmanı bağlantı ve yetkili tarayıcı anahtarı gerektirir.

## Kod ve görseller

Bu sürümde yazılan yeni uygulama kodu ve yeni belgeler için [MIT metni](./LICENSE.txt) kullanılır. Dağıtırken bildirimi koruyun. Kullanıcının sağladığı özgün dosyalar üzerindeki önceki haklar saklıdır. MIT bildirimi, üçüncü taraf kodunu, veri setlerini, hizmetleri veya önceden var olan kullanıcı çalışmalarını yeniden lisanslamaz. Yükleyenin kendi çalışması olarak sunduğu uygulama ve ikon için bağımsız bir hak zinciri veya marka tescili incelemesi yapılmadı.

| Dosya | Kaynak, değişiklik ve koşul |
| --- | --- |
| `.nojekyll` | Boş GitHub Pages yapılandırma işareti. |
| `index.html` | Kullanıcının arayüzü ve yeni düzenlemeler. Kaynağı belirtilmeyen simge setlerine benzeyen uçak, ayar, sis, ses, ok ve oynatma şekilleri yeniden çizildi. Kalan basit geometriler ve yazı karakterleri belge içinde. Harici ikon paketi yok. |
| `styles.css` | Kullanıcının stilleri ve yeni düzenlemeler. Sistem yazı tipi ailesi kullanılır. Font dosyası, web fontu, dış görsel veya tema yüklenmez. |
| `js/app.js` | Önceki `app.js` ve yeni uygulama akışı. Koltuk simgeleri yeniden çizildi. Mevcut ortam sesleri ve kısa uyarılar Web Audio ile cihazda sentezlenir. Ses kaydı, örnek paketi veya müzik dosyası yok. |
| `js/airports.js` | Eski `airports.js` içinden küresel geometri hesapları uyarlandı. Yeni arama ve JSON okuyucu eklendi. Önceki el yapımı havalimanı listesi ve doğrulanamayan satırları dağıtılmıyor. |
| `js/camera.js` | Yeni kamera, yön ve SVG havalimanı noktaları. Leaflet genel API'sini kullanır. |
| `js/fog.js` | Yeni SVG maskesi ve rota görünürlük hesabı. Harici doku yok. |
| `js/reference.js` | Ülke, şehir ve havalimanı etiketlerinin çakışmalarını önleyen yerleşim kodu. Yer adları Natural Earth verilerinden gelir. |
| `js/basemap.js` | Yerel Natural Earth geometrisinin okunması, kırpılması ve SVG ile çizimi için yazılan kod. Leaflet genel API'sini kullanır. |
| `js/config.js` | Tarayıcı anahtarı için yapılandırma nesnesi. Dağıtılan şablonda gerçek bir anahtar yoktur. |
| `js/imagery.js` | Yerel ve uzak katmanlar arasında geçiş, hata yönetimi, döşeme istekleri ve dinamik atıf için yeni kod. Yerel Leaflet API'sini kullanır. Esri SDK'sı dağıtılmaz. |
| `js/backup.js` | Yeni yerel hatırlatma kodu. Kullanıcı verisini harici bir hizmete göndermez. |
| `sw.js` | Yeniden yazılan yerel paket önbelleği. Üçüncü taraf HTTP yanıtları Cache Storage'a girmez. |
| `manifest.json` | Kullanıcının PWA tanımı, güncel ad ve simge bağlantıları. |
| `icon.svg` | Kullanıcının sağladığı özgün küre, rota ve uçak tasarımı. Erişilebilir adı Türkçeleştirildi. Dosyada dış kaynağa bağlanan görsel, marka logosu ya da font yok. |
| `icons/icon-180.png`, `icons/icon-192.png`, `icons/icon-512.png` | Her biri aynı SVG'nin doğrudan Chromium çıktısıdır. SVG ile aynı haklar geçerlidir. |
| `scripts/airports.py` | Yeni Python standart kitaplık betiği. OurAirports verisini indirip süzer. |
| `scripts/icons.py` | Yeni PNG üretim betiği. Yalnızca üretim sırasında [Playwright](https://github.com/microsoft/playwright-python/blob/main/LICENSE) (Apache-2.0) ve tarayıcı kullanır. Bunlar paket içinde dağıtılmaz. |
| `scripts/labels.py` | Yeni Natural Earth dönüştürücüsü. Yalnızca üretimde [PyShp](https://pypi.org/project/pyshp/) (MIT) kullanır. |
| `vendor/leaflet.js` | [Leaflet 1.9.4](https://registry.npmjs.org/leaflet/-/leaflet-1.9.4.tgz) dağıtımı, BSD-2-Clause. Kaynak haritası yorumu kaldırıldı. Üst bilgi korundu. |
| `vendor/leaflet.css` | Aynı dağıtım ve lisans. Kullanılmayan katman/sembol PNG bağlantıları çıkarıldı. |
| `vendor/leaflet-LICENSE.txt` | Leaflet'in eksiksiz telif, izin ve garanti reddi metni. İki dağıtım dosyasıyla birlikte muhafaza edin. |
| `README.md`, `THIRD_PARTY_NOTICES.md` | Yeni proje belgeleri. Bağlantılar ve kaynak isimleri ilgili sağlayıcıları tanımlar. |
| `LICENSE.txt` | Yeni katkılar için standart MIT izin ve garanti reddi metni. |

## Yerel veri dosyaları

| Dosya | Köken ve koşul |
| --- | --- |
| `data/airports.json` | [OurAirports indirme ve veri koşulları](https://ourairports.com/data/) altında Public Domain. Atıf isteğe bağlı. Kaynak ve değişiklikler belirtilmiştir. `airports.csv` ve `runways.csv` birleştirildi, ayıklandı ve bazı Türkçe arama adları eklendi. DHMİ yalnızca çapraz kontrol için kullanıldı. DHMİ tablosu veya logosu dağıtılmaz. |
| `data/geography.json` | Natural Earth 1:10.000.000 ölçeğindeki [kara 5.1.1](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_land.zip), [göller 5.0.0](https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_lakes.zip) ve [kara sınırları 5.1.0](https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_admin_0_boundary_lines_land.zip). Kamu malı. Koordinatlar Web Mercator sistemine dönüştürüldü ve farkları kodlandı. Kıyılar kara ve göl halkalarından üretilir. Kaynaktaki yapay “Null Island” test kaydı çıkarıldı. |
| `data/labels.json` | Natural Earth [ülkeler 5.1.1](https://naturalearth.s3.amazonaws.com/50m_cultural/ne_50m_admin_0_countries.zip) ve [yerleşimler 5.1.2](https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_populated_places.zip). Kamu malı. Adlar, koordinatlar ve görünürlük ölçekleri yerel kullanıma uyarlandı. |

## Natural Earth

Made with Natural Earth. [Proje lisansı](https://github.com/nvkelso/natural-earth-vector/blob/master/LICENSE.md) ve [kullanım koşulları](https://www.naturalearthdata.com/about/terms-of-use/) harita verilerini kamu malı olarak belirtir. Değişiklik, ticari kullanım, çevrimdışı saklama ve yeniden dağıtım serbesttir. Atıf zorunlu değildir. Kaynak adı arayüzde korunur. Natural Earth logosu kullanılmaz.

Yer adları, kıyılar ve sınırlar genelleştirilmiştir. Harita hukuki sınır tespiti veya seyrüsefer için kullanılamaz. Bu kaynak incelemesi tüm ülkeler ve tüm kullanım biçimleri için hukuki garanti vermez.

## Esri World Imagery

[ArcGIS Location Platform](https://location.arcgis.com/) üzerinden çevrimiçi kullanılan [World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9) lisanslı bir hizmettir. Görüntüler ile sağlayıcı verileri üzerindeki haklar Esri ve ilgili hak sahiplerine aittir. Uygulamanın MIT lisansı veya Natural Earth'ün kamu malı koşulları bu görüntülere uygulanmaz. ZIP içinde uydu karosu veya Esri marka görseli bulunmaz.

- Kaynak [Imagery Standard](https://developers.arcgis.com/rest/basemap-styles/arcgis-imagery-standard-style-get/) altında tanımlanan etiketsiz uydu görüntüsüdür. Kullanılan hizmet `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer` adresindedir. [Map Tile](https://developers.arcgis.com/rest/services-reference/enterprise/map-tile/) düzeni `/tile/{z}/{y}/{x}?token=…&blankTile=false` şeklindedir. [Static Basemap Tiles](https://developers.arcgis.com/rest/static-basemap-tiles/) içindeki Imagery Labels, ayrı bir yazı katmanıdır ve kullanılmaz.
- Uydu görünümünde [Esri atıf kuralları](https://developers.arcgis.com/documentation/esri-and-data-attribution/interactive-maps/) uyarınca **Powered by Esri** bağlantısı ve servis üst verisindeki `copyrightText` gösterilir. [Bölgesel sağlayıcı listesi](https://static.arcgis.com/attribution/World_Imagery?f=json) görünür alan ve ölçeğe göre süzülür. Küçük ekranda **Kaynaklar** ile tam metin açılır. Gerekli atıflar alınamazsa yerel harita kullanılır.
- Yalnızca görünüm için gereken karolar talep edilir. Tarayıcıda çalışan katman ekrandaki görüntüleri geçici olarak tutar. İsteklerde `cache: 'no-store'` kullanılır. Service Worker dış istekleri önbelleğe almaz. Toplu indirme, kalıcı karo depolama ve görüntüleri çevrimdışı dağıtma uygulanmaz.
- Uydu etkinleştirildiğinde IP adresi, yönlendiren alan adı ve görüntülenen harita bölgesini belirleyen karo koordinatları ilgili servise iletilebilir. Yerel ders kayıtları ve yedekler bu isteklere eklenmez.
- Yayıncı [kimlik doğrulama](https://developers.arcgis.com/documentation/security-and-authentication/api-key-authentication/), [fiyatlandırma](https://location.arcgis.com/pricing/) ve [Esri koşullarını](https://www.esri.com/en-us/legal/terms/master-agreement) kendi hesabı ve kullanım amacı için doğrulamalıdır. Ücretsiz kullanım sınırı veya her anahtara erişim garantisi verilmez.
