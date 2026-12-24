/* ==========================================================================
   Focus Flight PWA v2 — Havalimanı Veritabanı & Coğrafi Motor (airports.js)
   - Çevrimdışı dünya + tüm Türkiye + kapalı/tarihi meydanlar başlangıç paketi
   - IndexedDB kalıcı depolama + küresel OurAirports CSV / JSON içe aktarma
   - Hızlı Türkçe duyarlı arama, süreye göre hedef bulma, büyük daire hesabı
   ========================================================================== */

(function (global) {
  'use strict';

  var DB_NAME = 'focus-flight-airport-db';
  var DB_VERSION = 1;
  var STORE_NAME = 'datasets';
  var STORE_KEY = 'global-airports-v1';

  // Açık kaynak küresel havalimanı veri seti (kapalı meydanlar dahil)
  var REMOTE_CSV_URLS = [
    'https://davidmegginson.github.io/ourairports-data/airports.csv',
    'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv'
  ];

  /* ------------------------------------------------------------------------
     Ülke Adları (Türkçe) ve Bölge Sınıflandırması
     ------------------------------------------------------------------------ */

  var COUNTRY_TR = {
    TR: 'Türkiye',
    CY: 'Kıbrıs',
    GB: 'Birleşik Krallık',
    IE: 'İrlanda',
    FR: 'Fransa',
    DE: 'Almanya',
    NL: 'Hollanda',
    BE: 'Belçika',
    LU: 'Lüksemburg',
    CH: 'İsviçre',
    AT: 'Avusturya',
    IT: 'İtalya',
    ES: 'İspanya',
    PT: 'Portekiz',
    GR: 'Yunanistan',
    BG: 'Bulgaristan',
    RO: 'Romanya',
    HU: 'Macaristan',
    PL: 'Polonya',
    CZ: 'Çekya',
    SK: 'Slovakya',
    HR: 'Hırvatistan',
    SI: 'Slovenya',
    RS: 'Sırbistan',
    BA: 'Bosna-Hersek',
    ME: 'Karadağ',
    AL: 'Arnavutluk',
    MK: 'Kuzey Makedonya',
    XK: 'Kosova',
    DK: 'Danimarka',
    SE: 'İsveç',
    NO: 'Norveç',
    FI: 'Finlandiya',
    IS: 'İzlanda',
    EE: 'Estonya',
    LV: 'Letonya',
    LT: 'Litvanya',
    UA: 'Ukrayna',
    MD: 'Moldova',
    BY: 'Belarus',
    RU: 'Rusya',
    MT: 'Malta',
    GE: 'Gürcistan',
    AZ: 'Azerbaycan',
    AM: 'Ermenistan',
    AE: 'Birleşik Arap Emirlikleri',
    QA: 'Katar',
    SA: 'Suudi Arabistan',
    OM: 'Umman',
    KW: 'Kuveyt',
    BH: 'Bahreyn',
    JO: 'Ürdün',
    LB: 'Lübnan',
    IL: 'İsrail',
    PS: 'Filistin',
    IQ: 'Irak',
    IR: 'İran',
    SY: 'Suriye',
    YE: 'Yemen',
    EG: 'Mısır',
    MA: 'Fas',
    TN: 'Tunus',
    DZ: 'Cezayir',
    LY: 'Libya',
    ZA: 'Güney Afrika',
    ET: 'Etiyopya',
    KE: 'Kenya',
    TZ: 'Tanzanya',
    UG: 'Uganda',
    NG: 'Nijerya',
    GH: 'Gana',
    SN: 'Senegal',
    CI: 'Fildişi Sahili',
    MU: 'Mauritius',
    SC: 'Seyşeller',
    SD: 'Sudan',
    AO: 'Angola',
    NA: 'Namibya',
    ZW: 'Zimbabve',
    ZM: 'Zambiya',
    RW: 'Ruanda',
    JP: 'Japonya',
    KR: 'Güney Kore',
    CN: 'Çin',
    HK: 'Hong Kong',
    MO: 'Makao',
    TW: 'Tayvan',
    SG: 'Singapur',
    MY: 'Malezya',
    TH: 'Tayland',
    VN: 'Vietnam',
    ID: 'Endonezya',
    PH: 'Filipinler',
    IN: 'Hindistan',
    PK: 'Pakistan',
    BD: 'Bangladeş',
    NP: 'Nepal',
    LK: 'Sri Lanka',
    MV: 'Maldivler',
    KZ: 'Kazakistan',
    UZ: 'Özbekistan',
    KG: 'Kırgızistan',
    TM: 'Türkmenistan',
    TJ: 'Tacikistan',
    MN: 'Moğolistan',
    MM: 'Myanmar',
    KH: 'Kamboçya',
    LA: 'Laos',
    BN: 'Brunei',
    AF: 'Afganistan',
    US: 'ABD',
    CA: 'Kanada',
    MX: 'Meksika',
    PA: 'Panama',
    CR: 'Kosta Rika',
    CU: 'Küba',
    BS: 'Bahamalar',
    DO: 'Dominik Cumhuriyeti',
    JM: 'Jamaika',
    PR: 'Porto Riko',
    GT: 'Guatemala',
    BR: 'Brezilya',
    AR: 'Arjantin',
    CL: 'Şili',
    CO: 'Kolombiya',
    PE: 'Peru',
    EC: 'Ekvador',
    VE: 'Venezuela',
    UY: 'Uruguay',
    PY: 'Paraguay',
    BO: 'Bolivya',
    AU: 'Avustralya',
    NZ: 'Yeni Zelanda',
    FJ: 'Fiji',
    PF: 'Fransız Polinezyası',
    GU: 'Guam',
    PG: 'Papua Yeni Gine'
  };

  var REGION_BY_COUNTRY = {
    TR: 'TR',
    GB: 'EU', IE: 'EU', FR: 'EU', DE: 'EU', NL: 'EU', BE: 'EU', LU: 'EU',
    CH: 'EU', AT: 'EU', IT: 'EU', ES: 'EU', PT: 'EU', GR: 'EU', BG: 'EU',
    RO: 'EU', HU: 'EU', PL: 'EU', CZ: 'EU', SK: 'EU', HR: 'EU', SI: 'EU',
    RS: 'EU', BA: 'EU', ME: 'EU', AL: 'EU', MK: 'EU', XK: 'EU', DK: 'EU',
    SE: 'EU', NO: 'EU', FI: 'EU', IS: 'EU', EE: 'EU', LV: 'EU', LT: 'EU',
    UA: 'EU', MD: 'EU', BY: 'EU', RU: 'EU', MT: 'EU', CY: 'EU', GE: 'EU',
    AZ: 'EU', AM: 'EU',
    JP: 'AS', KR: 'AS', CN: 'AS', HK: 'AS', MO: 'AS', TW: 'AS', SG: 'AS',
    MY: 'AS', TH: 'AS', VN: 'AS', ID: 'AS', PH: 'AS', IN: 'AS', PK: 'AS',
    BD: 'AS', NP: 'AS', LK: 'AS', MV: 'AS', KZ: 'AS', UZ: 'AS', KG: 'AS',
    TM: 'AS', TJ: 'AS', MN: 'AS', MM: 'AS', KH: 'AS', LA: 'AS', BN: 'AS',
    AF: 'AS', AE: 'AS', QA: 'AS', SA: 'AS', OM: 'AS', KW: 'AS', BH: 'AS',
    JO: 'AS', LB: 'AS', IL: 'AS', PS: 'AS', IQ: 'AS', IR: 'AS', SY: 'AS',
    YE: 'AS',
    EG: 'AF', MA: 'AF', TN: 'AF', DZ: 'AF', LY: 'AF', ZA: 'AF', ET: 'AF',
    KE: 'AF', TZ: 'AF', UG: 'AF', NG: 'AF', GH: 'AF', SN: 'AF', CI: 'AF',
    MU: 'AF', SC: 'AF', SD: 'AF', AO: 'AF', NA: 'AF', ZW: 'AF', ZM: 'AF',
    RW: 'AF',
    US: 'NA', CA: 'NA', MX: 'NA', PA: 'NA', CR: 'NA', CU: 'NA', BS: 'NA',
    DO: 'NA', JM: 'NA', PR: 'NA', GT: 'NA', BZ: 'NA', HN: 'NA', SV: 'NA',
    NI: 'NA', HT: 'NA', BB: 'NA', TT: 'NA', GL: 'NA',
    BR: 'SA', AR: 'SA', CL: 'SA', CO: 'SA', PE: 'SA', EC: 'SA', VE: 'SA',
    UY: 'SA', PY: 'SA', BO: 'SA', GY: 'SA', SR: 'SA',
    AU: 'OC', NZ: 'OC', FJ: 'OC', PF: 'OC', GU: 'OC', PG: 'OC', NC: 'OC',
    WS: 'OC', TO: 'OC', VU: 'OC'
  };

  var REGION_LABELS = {
    TR: 'Türkiye',
    EU: 'Avrupa',
    AS: 'Asya',
    NA: 'Kuzey Amerika',
    SA: 'Güney Amerika',
    AF: 'Afrika',
    OC: 'Okyanusya'
  };

  /* ------------------------------------------------------------------------
     Yerleşik Çevrimdışı Başlangıç Paketi
     Biçim: [code, icao, name, city, countryCode, lat, lon, type, closedYear, popular]
     type: 'L' (Büyük), 'M' (Orta), 'S' (Küçük), 'C' (Kapalı / Tarihi)
     ------------------------------------------------------------------------ */

  var BUILTIN_TUPLES = [
    // --- TÜRKİYE (Açık + Kapalı Tarihi Meydanlar) ---
    ['IST', 'LTFM', 'İstanbul Havalimanı', 'İstanbul', 'TR', 41.2753, 28.7519, 'L', 0, 1],
    ['SAW', 'LTFJ', 'Sabiha Gökçen Havalimanı', 'İstanbul', 'TR', 40.8986, 29.3092, 'L', 0, 1],
    ['ISL', 'LTBA', 'İstanbul Atatürk Havalimanı (Kapalı)', 'İstanbul', 'TR', 40.9769, 28.8146, 'C', 2019, 1],
    ['ESB', 'LTAC', 'Ankara Esenboğa Havalimanı', 'Ankara', 'TR', 40.1281, 32.9951, 'L', 0, 1],
    ['ADB', 'LTBJ', 'İzmir Adnan Menderes Havalimanı', 'İzmir', 'TR', 38.2924, 27.1570, 'L', 0, 1],
    ['AYT', 'LTAI', 'Antalya Havalimanı', 'Antalya', 'TR', 36.8987, 30.8005, 'L', 0, 1],
    ['COV', 'LTDB', 'Çukurova Uluslararası Havalimanı', 'Mersin / Adana', 'TR', 36.8994, 35.0672, 'L', 0, 1],
    ['ADA', 'LTAF', 'Adana Şakirpaşa Havalimanı (Kapalı)', 'Adana', 'TR', 36.9822, 35.2804, 'C', 2024, 1],
    ['BJV', 'LTFE', 'Milas-Bodrum Havalimanı', 'Muğla / Bodrum', 'TR', 37.2506, 27.6643, 'L', 0, 1],
    ['DLM', 'LTBS', 'Dalaman Havalimanı', 'Muğla / Dalaman', 'TR', 36.7131, 28.7925, 'L', 0, 1],
    ['TZX', 'LTCG', 'Trabzon Havalimanı', 'Trabzon', 'TR', 40.9951, 39.7897, 'M', 0, 1],
    ['GZT', 'LTAJ', 'Gaziantep Oğuzeli Havalimanı', 'Gaziantep', 'TR', 36.9472, 37.4787, 'M', 0, 0],
    ['ASR', 'LTAU', 'Kayseri Erkilet Havalimanı', 'Kayseri', 'TR', 38.7704, 35.4954, 'M', 0, 0],
    ['KYA', 'LTAN', 'Konya Havalimanı', 'Konya', 'TR', 37.9790, 32.5619, 'M', 0, 0],
    ['NAV', 'LTAZ', 'Kapadokya Havalimanı', 'Nevşehir', 'TR', 38.7719, 34.5345, 'M', 0, 1],
    ['DIY', 'LTCC', 'Diyarbakır Havalimanı', 'Diyarbakır', 'TR', 37.8939, 40.2010, 'M', 0, 0],
    ['ERZ', 'LTCE', 'Erzurum Havalimanı', 'Erzurum', 'TR', 39.9565, 41.1702, 'M', 0, 0],
    ['VAN', 'LTCI', 'Van Ferit Melen Havalimanı', 'Van', 'TR', 38.4682, 43.3323, 'M', 0, 0],
    ['SZF', 'LTFH', 'Samsun Çarşamba Havalimanı', 'Samsun', 'TR', 41.2545, 36.5671, 'M', 0, 0],
    ['RZV', 'LTFO', 'Rize-Artvin Havalimanı', 'Rize', 'TR', 41.1792, 40.8289, 'M', 0, 0],
    ['OGU', 'LTCB', 'Ordu-Giresun Havalimanı', 'Ordu', 'TR', 40.9670, 38.0796, 'M', 0, 0],
    ['GZP', 'LTFG', 'Gazipaşa-Alanya Havalimanı', 'Alanya', 'TR', 36.2992, 32.3006, 'M', 0, 0],
    ['DNZ', 'LTAY', 'Denizli Çardak Havalimanı', 'Denizli', 'TR', 37.7856, 29.7013, 'M', 0, 0],
    ['EDO', 'LTFD', 'Balıkesir Koca Seyit Havalimanı', 'Edremit', 'TR', 39.5546, 27.0138, 'M', 0, 0],
    ['YEI', 'LTBR', 'Bursa Yenişehir Havalimanı', 'Bursa', 'TR', 40.2552, 29.5626, 'M', 0, 0],
    ['KCO', 'LTBQ', 'Cengiz Topel Havalimanı', 'Kocaeli', 'TR', 40.7350, 30.0833, 'M', 0, 1],
    ['ONQ', 'LTAS', 'Zonguldak Çaycuma Havalimanı', 'Zonguldak', 'TR', 41.5064, 32.0886, 'M', 0, 1],
    ['CKZ', 'LTBH', 'Çanakkale Havalimanı', 'Çanakkale', 'TR', 40.1377, 26.4268, 'M', 0, 0],
    ['HTY', 'LTDA', 'Hatay Havalimanı', 'Hatay', 'TR', 36.3628, 36.2822, 'M', 0, 0],
    ['MLX', 'LTAT', 'Malatya Erhaç Havalimanı', 'Malatya', 'TR', 38.4353, 38.0910, 'M', 0, 0],
    ['EZS', 'LTCA', 'Elazığ Havalimanı', 'Elazığ', 'TR', 38.6069, 39.2914, 'M', 0, 0],
    ['VAS', 'LTAR', 'Sivas Nuri Demirağ Havalimanı', 'Sivas', 'TR', 39.8138, 36.9035, 'M', 0, 0],
    ['KCM', 'LTCN', 'Kahramanmaraş Havalimanı', 'Kahramanmaraş', 'TR', 37.5390, 37.9534, 'M', 0, 0],
    ['GNY', 'LTCS', 'Şanlıurfa GAP Havalimanı', 'Şanlıurfa', 'TR', 37.4450, 38.8966, 'M', 0, 0],
    ['MQM', 'LTCR', 'Mardin Prof. Dr. Aziz Sancar', 'Mardin', 'TR', 37.2233, 40.6317, 'M', 0, 0],
    ['KSY', 'LTCF', 'Kars Harakani Havalimanı', 'Kars', 'TR', 40.5622, 43.1150, 'M', 0, 0],
    ['AJI', 'LTCO', 'Ağrı Ahmed-i Hani Havalimanı', 'Ağrı', 'TR', 39.6546, 43.0271, 'M', 0, 0],
    ['IGD', 'LTCT', 'Iğdır Şehit Bülent Aydın', 'Iğdır', 'TR', 39.9830, 43.8665, 'M', 0, 0],
    ['MSR', 'LTCK', 'Muş Sultan Alparslan Havalimanı', 'Muş', 'TR', 38.7478, 41.6612, 'M', 0, 0],
    ['BGG', 'LTCU', 'Bingöl Havalimanı', 'Bingöl', 'TR', 38.8611, 40.5925, 'S', 0, 0],
    ['BAL', 'LTCJ', 'Batman Havalimanı', 'Batman', 'TR', 37.9290, 41.1166, 'M', 0, 0],
    ['SXZ', 'LTCL', 'Siirt Havalimanı', 'Siirt', 'TR', 37.9789, 41.8404, 'S', 0, 0],
    ['NKT', 'LTCV', 'Şırnak Şerafettin Elçi Havalimanı', 'Şırnak', 'TR', 37.3639, 42.0600, 'S', 0, 0],
    ['YKO', 'LTCW', 'Hakkari Yüksekova Selahaddin Eyyubi', 'Hakkari', 'TR', 37.5519, 44.2383, 'S', 0, 0],
    ['ERC', 'LTCD', 'Erzincan Yıldırım Akbulut', 'Erzincan', 'TR', 39.7102, 40.1942, 'M', 0, 0],
    ['MZH', 'LTAP', 'Amasya Merzifon Havalimanı', 'Amasya', 'TR', 40.8294, 35.5219, 'M', 0, 0],
    ['KFS', 'LTAL', 'Kastamonu Havalimanı', 'Kastamonu', 'TR', 41.3142, 33.7958, 'S', 0, 0],
    ['NOP', 'LTCM', 'Sinop Havalimanı', 'Sinop', 'TR', 42.0158, 35.0664, 'S', 0, 0],
    ['TJK', 'LTAW', 'Tokat Havalimanı', 'Tokat', 'TR', 40.3063, 36.3711, 'S', 0, 0],
    ['KZR', 'LTBZ', 'Zafer Havalimanı', 'Kütahya', 'TR', 39.1114, 30.1300, 'M', 0, 0],
    ['AOE', 'LTBY', 'Hasan Polatkan Havalimanı', 'Eskişehir', 'TR', 39.8099, 30.5194, 'M', 0, 0],
    ['TEQ', 'LTBU', 'Tekirdağ Çorlu Atatürk Havalimanı', 'Tekirdağ', 'TR', 41.1383, 27.9191, 'M', 0, 0],
    ['USQ', 'LTBO', 'Uşak Havalimanı', 'Uşak', 'TR', 38.6815, 29.4717, 'S', 0, 0],
    ['ADF', 'LTCP', 'Adıyaman Havalimanı', 'Adıyaman', 'TR', 37.7314, 38.4689, 'S', 0, 0],
    ['ISE', 'LTFC', 'Isparta Süleyman Demirel', 'Isparta', 'TR', 37.8554, 30.3684, 'M', 0, 0],
    ['BZI', 'LTBF', 'Balıkesir Merkez Havalimanı', 'Balıkesir', 'TR', 39.6193, 27.9260, 'S', 0, 0],
    ['ECN', 'LCEN', 'Ercan Uluslararası Havalimanı', 'Lefkoşa', 'CY', 35.1547, 33.4961, 'M', 0, 1],
    ['NIC', 'LCNC', 'Lefkoşa Uluslararası (Kapalı)', 'Lefkoşa', 'CY', 35.1544, 33.2722, 'C', 1974, 0],

    // --- AVRUPA & KAFKASYA ---
    ['LHR', 'EGLL', 'Heathrow Airport', 'Londra', 'GB', 51.4700, -0.4543, 'L', 0, 1],
    ['LGW', 'EGKK', 'Gatwick Airport', 'Londra', 'GB', 51.1481, -0.1903, 'L', 0, 0],
    ['MAN', 'EGCC', 'Manchester Airport', 'Manchester', 'GB', 53.3537, -2.2750, 'L', 0, 0],
    ['EDI', 'EGPH', 'Edinburgh Airport', 'Edinburgh', 'GB', 55.9500, -3.3725, 'M', 0, 0],
    ['DUB', 'EIDW', 'Dublin Airport', 'Dublin', 'IE', 53.4213, -6.2701, 'L', 0, 0],
    ['CDG', 'LFPG', 'Charles de Gaulle', 'Paris', 'FR', 49.0097, 2.5479, 'L', 0, 1],
    ['ORY', 'LFPO', 'Paris Orly', 'Paris', 'FR', 48.7233, 2.3794, 'L', 0, 0],
    ['NCE', 'LFMN', 'Nice Côte d\'Azur', 'Nice', 'FR', 43.6584, 7.2159, 'M', 0, 0],
    ['LYS', 'LFLL', 'Lyon-Saint Exupéry', 'Lyon', 'FR', 45.7256, 5.0811, 'M', 0, 0],
    ['MRS', 'LFML', 'Marseille Provence', 'Marsilya', 'FR', 43.4393, 5.2214, 'M', 0, 0],
    ['AMS', 'EHAM', 'Amsterdam Schiphol', 'Amsterdam', 'NL', 52.3086, 4.7639, 'L', 0, 1],
    ['BRU', 'EBBR', 'Brussels Airport', 'Brüksel', 'BE', 50.9014, 4.4844, 'L', 0, 0],
    ['LUX', 'ELLX', 'Luxembourg Airport', 'Lüksemburg', 'LU', 49.6266, 6.2115, 'M', 0, 0],
    ['FRA', 'EDDF', 'Frankfurt Airport', 'Frankfurt', 'DE', 50.0333, 8.5706, 'L', 0, 1],
    ['MUC', 'EDDM', 'Munich Airport', 'Münih', 'DE', 48.3538, 11.7861, 'L', 0, 1],
    ['BER', 'EDDB', 'Berlin Brandenburg', 'Berlin', 'DE', 52.3667, 13.5033, 'L', 0, 1],
    ['HAM', 'EDDH', 'Hamburg Airport', 'Hamburg', 'DE', 53.6304, 9.9882, 'M', 0, 0],
    ['DUS', 'EDDL', 'Düsseldorf Airport', 'Düsseldorf', 'DE', 51.2895, 6.7668, 'L', 0, 0],
    ['STR', 'EDDS', 'Stuttgart Airport', 'Stuttgart', 'DE', 48.6899, 9.2220, 'M', 0, 0],
    ['CGN', 'EDDK', 'Köln Bonn Airport', 'Köln', 'DE', 50.8659, 7.1427, 'M', 0, 0],
    ['ZRH', 'LSZH', 'Zurich Airport', 'Zürih', 'CH', 47.4647, 8.5492, 'L', 0, 1],
    ['GVA', 'LSGG', 'Geneva Airport', 'Cenevre', 'CH', 46.2381, 6.1090, 'M', 0, 0],
    ['VIE', 'LOWW', 'Vienna International', 'Viyana', 'AT', 48.1103, 16.5697, 'L', 0, 1],
    ['PRG', 'LKPR', 'Václav Havel Airport', 'Prag', 'CZ', 50.1008, 14.2600, 'L', 0, 1],
    ['WAW', 'EPWA', 'Warsaw Chopin', 'Varşova', 'PL', 52.1657, 20.9671, 'L', 0, 0],
    ['KRK', 'EPKK', 'Kraków John Paul II', 'Krakow', 'PL', 50.0777, 19.7848, 'M', 0, 0],
    ['BUD', 'LHBP', 'Budapest Ferenc Liszt', 'Budapeşte', 'HU', 47.4369, 19.2556, 'L', 0, 0],
    ['OTP', 'LROP', 'Henri Coandă', 'Bükreş', 'RO', 44.5711, 26.0850, 'L', 0, 0],
    ['SOF', 'LBSF', 'Sofia Airport', 'Sofya', 'BG', 42.6952, 23.4062, 'M', 0, 0],
    ['BEG', 'LYBE', 'Belgrade Nikola Tesla', 'Belgrad', 'RS', 44.8184, 20.3091, 'M', 0, 0],
    ['ZAG', 'LDZA', 'Zagreb Airport', 'Zagreb', 'HR', 45.7429, 16.0688, 'M', 0, 0],
    ['SJJ', 'LQSA', 'Sarajevo International', 'Saraybosna', 'BA', 43.8246, 18.3315, 'M', 0, 0],
    ['LJU', 'LJLJ', 'Ljubljana Jože Pučnik', 'Ljubljana', 'SI', 46.2237, 14.4576, 'M', 0, 0],
    ['TIA', 'LATI', 'Tirana International', 'Tiran', 'AL', 41.4147, 19.7206, 'M', 0, 0],
    ['SKP', 'LWSK', 'Skopje International', 'Üsküp', 'MK', 41.9616, 21.6214, 'M', 0, 0],
    ['ATH', 'LGAV', 'Atina Eleftherios Venizelos', 'Atina', 'GR', 37.9364, 23.9445, 'L', 0, 1],
    ['SKG', 'LGTS', 'Selanik Macedonia', 'Selanik', 'GR', 40.5197, 22.9709, 'M', 0, 0],
    ['HER', 'LGIR', 'Heraklion International', 'Girit', 'GR', 35.3397, 25.1803, 'M', 0, 0],
    ['LCA', 'LCLK', 'Larnaca International', 'Larnaka', 'CY', 34.8751, 33.6249, 'M', 0, 0],
    ['FCO', 'LIRF', 'Roma Fiumicino', 'Roma', 'IT', 41.8003, 12.2389, 'L', 0, 1],
    ['MXP', 'LIMC', 'Milano Malpensa', 'Milano', 'IT', 45.6306, 8.7281, 'L', 0, 1],
    ['VCE', 'LIPZ', 'Venice Marco Polo', 'Venedik', 'IT', 45.5053, 12.3519, 'M', 0, 0],
    ['NAP', 'LIRN', 'Napoli Capodichino', 'Napoli', 'IT', 40.8860, 14.2908, 'M', 0, 0],
    ['MAD', 'LEMD', 'Adolfo Suárez Madrid-Barajas', 'Madrid', 'ES', 40.4719, -3.5626, 'L', 0, 1],
    ['BCN', 'LEBL', 'Barcelona-El Prat', 'Barselona', 'ES', 41.2974, 2.0833, 'L', 0, 1],
    ['AGP', 'LEMG', 'Málaga Airport', 'Malaga', 'ES', 36.6749, -4.4991, 'M', 0, 0],
    ['PMI', 'LEPA', 'Palma de Mallorca', 'Mallorca', 'ES', 39.5517, 2.7388, 'L', 0, 0],
    ['LIS', 'LPPT', 'Lisbon Humberto Delgado', 'Lizbon', 'PT', 38.7742, -9.1342, 'L', 0, 1],
    ['OPO', 'LPPR', 'Francisco Sá Carneiro', 'Porto', 'PT', 41.2481, -8.6814, 'M', 0, 0],
    ['MLA', 'LMML', 'Malta International', 'Valletta', 'MT', 35.8575, 14.4775, 'M', 0, 0],
    ['CPH', 'EKCH', 'Copenhagen Airport', 'Kopenhag', 'DK', 55.6180, 12.6560, 'L', 0, 0],
    ['ARN', 'ESSA', 'Stockholm Arlanda', 'Stockholm', 'SE', 59.6519, 17.9186, 'L', 0, 0],
    ['OSL', 'ENGM', 'Oslo Gardermoen', 'Oslo', 'NO', 60.1939, 11.1004, 'L', 0, 0],
    ['HEL', 'EFHK', 'Helsinki-Vantaa', 'Helsinki', 'FI', 60.3172, 24.9633, 'L', 0, 0],
    ['KEF', 'BIKF', 'Keflavík International', 'Reykjavik', 'IS', 63.9850, -22.6056, 'M', 0, 1],
    ['RIX', 'EVRA', 'Riga International', 'Riga', 'LV', 56.9236, 23.9711, 'M', 0, 0],
    ['TLL', 'EETN', 'Tallinn Airport', 'Tallinn', 'EE', 59.4133, 24.8328, 'M', 0, 0],
    ['VNO', 'EYVI', 'Vilnius Airport', 'Vilnius', 'LT', 54.6341, 25.2858, 'M', 0, 0],
    ['SVO', 'UUEE', 'Sheremetyevo International', 'Moskova', 'RU', 55.9726, 37.4146, 'L', 0, 0],
    ['LED', 'ULLI', 'Pulkovo Airport', 'St. Petersburg', 'RU', 59.8003, 30.2625, 'L', 0, 0],
    ['KBP', 'UKBB', 'Boryspil International', 'Kiev', 'UA', 50.3450, 30.8947, 'L', 0, 0],
    ['TBS', 'UGTB', 'Tbilisi International', 'Tiflis', 'GE', 41.6692, 44.9547, 'M', 0, 1],
    ['GYD', 'UBBB', 'Haydar Aliyev Uluslararası', 'Bakü', 'AZ', 40.4675, 50.0467, 'L', 0, 1],
    ['EVN', 'UDYZ', 'Zvartnots International', 'Erivan', 'AM', 40.1473, 44.3959, 'M', 0, 0],

    // --- ORTA DOĞU & ASYA ---
    ['DXB', 'OMDB', 'Dubai International', 'Dubai', 'AE', 25.2532, 55.3657, 'L', 0, 1],
    ['DWC', 'OMDW', 'Al Maktoum International', 'Dubai', 'AE', 24.8964, 55.1614, 'L', 0, 0],
    ['AUH', 'OMAA', 'Zayed International', 'Abu Dabi', 'AE', 24.4330, 54.6511, 'L', 0, 0],
    ['DOH', 'OTHH', 'Hamad International', 'Doha', 'QA', 25.2731, 51.6081, 'L', 0, 1],
    ['JED', 'OEJN', 'King Abdulaziz International', 'Cidde', 'SA', 21.6796, 39.1565, 'L', 0, 0],
    ['RUH', 'OERK', 'King Khalid International', 'Riyad', 'SA', 24.9576, 46.6988, 'L', 0, 0],
    ['MCT', 'OOMS', 'Muscat International', 'Maskat', 'OM', 23.5933, 58.2844, 'L', 0, 0],
    ['KWI', 'OKKK', 'Kuwait International', 'Kuveyt', 'KW', 29.2266, 47.9689, 'L', 0, 0],
    ['BAH', 'OBBI', 'Bahrain International', 'Manama', 'BH', 26.2708, 50.6336, 'M', 0, 0],
    ['AMM', 'OJAI', 'Queen Alia International', 'Amman', 'JO', 31.7226, 35.9932, 'M', 0, 0],
    ['BEY', 'OLBA', 'Beirut-Rafic Hariri', 'Beyrut', 'LB', 33.8209, 35.4884, 'M', 0, 0],
    ['TLV', 'LLBG', 'Ben Gurion Airport', 'Tel Aviv', 'IL', 32.0114, 34.8867, 'L', 0, 0],
    ['BGW', 'ORBI', 'Baghdad International', 'Bağdat', 'IQ', 33.2625, 44.2346, 'M', 0, 0],
    ['IKA', 'OIIE', 'Imam Khomeini International', 'Tahran', 'IR', 35.4161, 51.1522, 'L', 0, 0],
    ['ALA', 'UAAA', 'Almaty International', 'Almatı', 'KZ', 43.3521, 77.0405, 'L', 0, 0],
    ['NQZ', 'UACC', 'Nursultan Nazarbayev', 'Astana', 'KZ', 51.0222, 71.4669, 'L', 0, 0],
    ['TAS', 'UTTT', 'Islam Karimov Tashkent', 'Taşkent', 'UZ', 41.2579, 69.2812, 'L', 0, 0],
    ['FRU', 'UCFM', 'Manas International', 'Bişkek', 'KG', 43.0613, 74.4776, 'M', 0, 0],
    ['DEL', 'VIDP', 'Indira Gandhi International', 'Delhi', 'IN', 28.5665, 77.1031, 'L', 0, 1],
    ['BOM', 'VABB', 'Chhatrapati Shivaji Maharaj', 'Mumbai', 'IN', 19.0896, 72.8656, 'L', 0, 0],
    ['BLR', 'VOBL', 'Kempegowda International', 'Bengaluru', 'IN', 13.1979, 77.7063, 'L', 0, 0],
    ['MAA', 'VOMM', 'Chennai International', 'Chennai', 'IN', 12.9941, 80.1709, 'L', 0, 0],
    ['CCU', 'VECC', 'Netaji Subhas Chandra Bose', 'Kalküta', 'IN', 22.6547, 88.4467, 'L', 0, 0],
    ['ISB', 'OPIS', 'Islamabad International', 'İslamabad', 'PK', 33.5490, 72.8286, 'L', 0, 0],
    ['KHI', 'OPKC', 'Jinnah International', 'Karaçi', 'PK', 24.9065, 67.1608, 'L', 0, 0],
    ['DAC', 'VGHS', 'Hazrat Shahjalal', 'Dakka', 'BD', 23.8433, 90.3978, 'L', 0, 0],
    ['KTM', 'VNKT', 'Tribhuvan International', 'Katmandu', 'NP', 27.6966, 85.3591, 'M', 0, 0],
    ['CMB', 'VCBI', 'Bandaranaike International', 'Kolombo', 'LK', 7.1808, 79.8841, 'L', 0, 0],
    ['MLE', 'VRMM', 'Velana International', 'Malé', 'MV', 4.1918, 73.5291, 'M', 0, 1],
    ['BKK', 'VTBS', 'Suvarnabhumi Airport', 'Bangkok', 'TH', 13.6811, 100.7473, 'L', 0, 1],
    ['DMK', 'VTBD', 'Don Mueang International', 'Bangkok', 'TH', 13.9126, 100.6068, 'L', 0, 0],
    ['HKT', 'VTSP', 'Phuket International', 'Phuket', 'TH', 8.1132, 98.3169, 'M', 0, 0],
    ['SIN', 'WSSS', 'Singapore Changi Airport', 'Singapur', 'SG', 1.3644, 103.9915, 'L', 0, 1],
    ['KUL', 'WMKK', 'Kuala Lumpur International', 'Kuala Lumpur', 'MY', 2.7456, 101.7099, 'L', 0, 0],
    ['CGK', 'WIII', 'Soekarno-Hatta', 'Cakarta', 'ID', -6.1256, 106.6559, 'L', 0, 0],
    ['DPS', 'WADD', 'I Gusti Ngurah Rai', 'Bali', 'ID', -8.7482, 115.1672, 'L', 0, 1],
    ['HAN', 'VVNB', 'Noi Bai International', 'Hanoi', 'VN', 21.2212, 105.8072, 'L', 0, 0],
    ['SGN', 'VVTS', 'Tan Son Nhat', 'Ho Chi Minh', 'VN', 10.8188, 106.6519, 'L', 0, 0],
    ['MNL', 'RPLL', 'Ninoy Aquino International', 'Manila', 'PH', 14.5086, 121.0198, 'L', 0, 0],
    ['PEK', 'ZBAA', 'Beijing Capital', 'Pekin', 'CN', 40.0799, 116.6031, 'L', 0, 1],
    ['PKX', 'ZBAD', 'Beijing Daxing', 'Pekin', 'CN', 39.5098, 116.4105, 'L', 0, 0],
    ['PVG', 'ZSPD', 'Shanghai Pudong', 'Şanghay', 'CN', 31.1443, 121.8083, 'L', 0, 1],
    ['CAN', 'ZGGG', 'Guangzhou Baiyun', 'Guangzhou', 'CN', 23.3924, 113.2988, 'L', 0, 0],
    ['SZX', 'ZGSZ', 'Shenzhen Bao\'an', 'Shenzhen', 'CN', 22.6393, 113.8107, 'L', 0, 0],
    ['CTU', 'ZUUU', 'Chengdu Shuangliu', 'Chengdu', 'CN', 30.5785, 103.9471, 'L', 0, 0],
    ['HKG', 'VHHH', 'Hong Kong International', 'Hong Kong', 'HK', 22.3080, 113.9185, 'L', 0, 1],
    ['TPE', 'RCTP', 'Taiwan Taoyuan', 'Taipei', 'TW', 25.0777, 121.2328, 'L', 0, 0],
    ['ICN', 'RKSI', 'Incheon International', 'Seul', 'KR', 37.4602, 126.4407, 'L', 0, 1],
    ['GMP', 'RKSS', 'Gimpo International', 'Seul', 'KR', 37.5583, 126.7906, 'L', 0, 0],
    ['PUS', 'RKPK', 'Gimhae International', 'Busan', 'KR', 35.1795, 128.9382, 'M', 0, 0],
    ['HND', 'RJTT', 'Tokyo Haneda Airport', 'Tokyo', 'JP', 35.5494, 139.7798, 'L', 0, 1],
    ['NRT', 'RJAA', 'Narita International', 'Tokyo', 'JP', 35.7647, 140.3864, 'L', 0, 1],
    ['KIX', 'RJBB', 'Kansai International', 'Osaka', 'JP', 34.4347, 135.2440, 'L', 0, 0],
    ['CTS', 'RJCC', 'New Chitose Airport', 'Sapporo', 'JP', 42.7752, 141.6923, 'L', 0, 0],
    ['FUK', 'RJFF', 'Fukuoka Airport', 'Fukuoka', 'JP', 33.5859, 130.4507, 'L', 0, 0],
    ['ULN', 'ZMCK', 'Chinggis Khaan International', 'Ulan Batur', 'MN', 47.6469, 106.8198, 'M', 0, 0],

    // --- AFRİKA ---
    ['CAI', 'HECA', 'Cairo International', 'Kahire', 'EG', 30.1219, 31.4056, 'L', 0, 1],
    ['SSH', 'HESH', 'Sharm El Sheikh', 'Şarm El-Şeyh', 'EG', 27.9773, 34.3950, 'M', 0, 0],
    ['HRG', 'HEGN', 'Hurghada International', 'Hurgada', 'EG', 27.1783, 33.7994, 'M', 0, 0],
    ['TUN', 'DTTA', 'Tunis-Carthage', 'Tunus', 'TN', 36.8510, 10.2272, 'M', 0, 0],
    ['ALG', 'DAAG', 'Houari Boumediene', 'Cezayir', 'DZ', 36.6910, 3.2154, 'L', 0, 0],
    ['CMN', 'GMMN', 'Mohammed V International', 'Kazablanka', 'MA', 33.3675, -7.5899, 'L', 0, 1],
    ['RAK', 'GMMX', 'Marrakesh Menara', 'Marakeş', 'MA', 31.6069, -8.0363, 'M', 0, 0],
    ['ADD', 'HAAB', 'Bole International', 'Addis Ababa', 'ET', 8.9779, 38.7993, 'L', 0, 0],
    ['NBO', 'HKJK', 'Jomo Kenyatta International', 'Nairobi', 'KE', -1.3192, 36.9278, 'L', 0, 0],
    ['ZNZ', 'HTZA', 'Abeid Amani Karume', 'Zanzibar', 'TZ', -6.2220, 39.2249, 'M', 0, 0],
    ['LOS', 'DNMM', 'Murtala Muhammed', 'Lagos', 'NG', 6.5774, 3.3212, 'L', 0, 0],
    ['ACC', 'DGAA', 'Kotoka International', 'Akra', 'GH', 5.6052, -0.1668, 'M', 0, 0],
    ['DKR', 'GOBD', 'Blaise Diagne', 'Dakar', 'SN', 14.6700, -17.0733, 'M', 0, 0],
    ['JNB', 'FAOR', 'O. R. Tambo International', 'Johannesburg', 'ZA', -26.1367, 28.2411, 'L', 0, 1],
    ['CPT', 'FACT', 'Cape Town International', 'Cape Town', 'ZA', -33.9715, 18.6021, 'L', 0, 1],
    ['MRU', 'FIMP', 'Sir Seewoosagur Ramgoolam', 'Mauritius', 'MU', -20.4302, 57.6836, 'M', 0, 0],

    // --- KUZEY AMERİKA ---
    ['JFK', 'KJFK', 'John F. Kennedy', 'New York', 'US', 40.6413, -73.7781, 'L', 0, 1],
    ['EWR', 'KEWR', 'Newark Liberty', 'Newark / NY', 'US', 40.6895, -74.1745, 'L', 0, 0],
    ['BOS', 'KBOS', 'Boston Logan', 'Boston', 'US', 42.3656, -71.0096, 'L', 0, 0],
    ['IAD', 'KIAD', 'Washington Dulles', 'Washington', 'US', 38.9531, -77.4565, 'L', 0, 0],
    ['PHL', 'KPHL', 'Philadelphia International', 'Philadelphia', 'US', 39.8744, -75.2424, 'L', 0, 0],
    ['ATL', 'KATL', 'Hartsfield-Jackson Atlanta', 'Atlanta', 'US', 33.6407, -84.4277, 'L', 0, 0],
    ['MIA', 'KMIA', 'Miami International', 'Miami', 'US', 25.7959, -80.2870, 'L', 0, 1],
    ['MCO', 'KMCO', 'Orlando International', 'Orlando', 'US', 28.4312, -81.3081, 'L', 0, 0],
    ['ORD', 'KORD', 'Chicago O\'Hare', 'Şikago', 'US', 41.9742, -87.9073, 'L', 0, 1],
    ['DTW', 'KDTW', 'Detroit Metropolitan', 'Detroit', 'US', 42.2124, -83.3534, 'L', 0, 0],
    ['MSP', 'KMSP', 'Minneapolis-Saint Paul', 'Minneapolis', 'US', 44.8848, -93.2223, 'L', 0, 0],
    ['DFW', 'KDFW', 'Dallas/Fort Worth', 'Dallas', 'US', 32.8998, -97.0403, 'L', 0, 0],
    ['IAH', 'KIAH', 'George Bush Intercontinental', 'Houston', 'US', 29.9902, -95.3368, 'L', 0, 0],
    ['DEN', 'KDEN', 'Denver International', 'Denver', 'US', 39.8561, -104.6737, 'L', 0, 0],
    ['PHX', 'KPHX', 'Phoenix Sky Harbor', 'Phoenix', 'US', 33.4373, -112.0078, 'L', 0, 0],
    ['LAS', 'KLAS', 'Harry Reid International', 'Las Vegas', 'US', 36.0840, -115.1537, 'L', 0, 0],
    ['LAX', 'KLAX', 'Los Angeles International', 'Los Angeles', 'US', 33.9416, -118.4085, 'L', 0, 1],
    ['SFO', 'KSFO', 'San Francisco International', 'San Francisco', 'US', 37.6213, -122.3790, 'L', 0, 1],
    ['SAN', 'KSAN', 'San Diego International', 'San Diego', 'US', 32.7338, -117.1933, 'L', 0, 0],
    ['SEA', 'KSEA', 'Seattle-Tacoma', 'Seattle', 'US', 47.4502, -122.3088, 'L', 0, 0],
    ['HNL', 'PHNL', 'Daniel K. Inouye', 'Honolulu', 'US', 21.3187, -157.9225, 'L', 0, 0],
    ['ANC', 'PANC', 'Ted Stevens Anchorage', 'Anchorage', 'US', 61.1743, -149.9962, 'L', 0, 0],
    ['YYZ', 'CYYZ', 'Toronto Pearson', 'Toronto', 'CA', 43.6777, -79.6248, 'L', 0, 1],
    ['YUL', 'CYUL', 'Montréal-Trudeau', 'Montreal', 'CA', 45.4706, -73.7408, 'L', 0, 0],
    ['YVR', 'CYVR', 'Vancouver International', 'Vancouver', 'CA', 49.1967, -123.1815, 'L', 0, 0],
    ['YYC', 'CYYC', 'Calgary International', 'Calgary', 'CA', 51.1215, -114.0076, 'L', 0, 0],
    ['MEX', 'MMMX', 'Benito Juárez', 'Mexico City', 'MX', 19.4361, -99.0719, 'L', 0, 0],
    ['CUN', 'MMUN', 'Cancún International', 'Cancún', 'MX', 21.0365, -86.8771, 'L', 0, 0],
    ['PTY', 'MPTO', 'Tocumen International', 'Panama', 'PA', 9.0714, -79.3835, 'L', 0, 0],
    ['HAV', 'MUHA', 'José Martí International', 'Havana', 'CU', 22.9892, -82.4091, 'M', 0, 0],
    ['PUJ', 'MDPC', 'Punta Cana International', 'Punta Cana', 'DO', 18.5674, -68.3634, 'M', 0, 0],

    // --- GÜNEY AMERİKA ---
    ['GRU', 'SBGR', 'São Paulo-Guarulhos', 'São Paulo', 'BR', -23.4356, -46.4731, 'L', 0, 1],
    ['GIG', 'SBGL', 'Rio de Janeiro Galeão', 'Rio de Janeiro', 'BR', -22.8099, -43.2506, 'L', 0, 1],
    ['BSB', 'SBBR', 'Brasília International', 'Brasília', 'BR', -15.8711, -47.9186, 'L', 0, 0],
    ['EZE', 'SAEZ', 'Ministro Pistarini Ezeiza', 'Buenos Aires', 'AR', -34.8222, -58.5358, 'L', 0, 1],
    ['SCL', 'SCEL', 'Arturo Merino Benítez', 'Santiago', 'CL', -33.3930, -70.7858, 'L', 0, 0],
    ['BOG', 'SKBO', 'El Dorado International', 'Bogotá', 'CO', 4.7016, -74.1469, 'L', 0, 0],
    ['LIM', 'SPJC', 'Jorge Chávez International', 'Lima', 'PE', -12.0219, -77.1143, 'L', 0, 0],
    ['UIO', 'SEQM', 'Mariscal Sucre (Yeni)', 'Quito', 'EC', -0.1292, -78.3575, 'L', 0, 0],
    ['MVD', 'SUMU', 'Carrasco International', 'Montevideo', 'UY', -34.8384, -56.0308, 'M', 0, 0],

    // --- OKYANUSYA ---
    ['SYD', 'YSSY', 'Sydney Kingsford Smith', 'Sidney', 'AU', -33.9399, 151.1753, 'L', 0, 1],
    ['MEL', 'YMML', 'Melbourne Airport', 'Melbourne', 'AU', -37.6690, 144.8410, 'L', 0, 0],
    ['BNE', 'YBBN', 'Brisbane Airport', 'Brisbane', 'AU', -27.3842, 153.1175, 'L', 0, 0],
    ['PER', 'YPPH', 'Perth Airport', 'Perth', 'AU', -31.9403, 115.9670, 'L', 0, 0],
    ['AKL', 'NZAA', 'Auckland Airport', 'Auckland', 'NZ', -37.0082, 174.7850, 'L', 0, 0],
    ['ZQN', 'NZQN', 'Queenstown Airport', 'Queenstown', 'NZ', -45.0211, 168.7392, 'M', 0, 0],
    ['NAN', 'NFFN', 'Nadi International', 'Nadi', 'FJ', -17.7554, 177.4430, 'M', 0, 0],
    ['PPT', 'NTAA', 'Fa\'a\'ā International', 'Tahiti', 'PF', -17.5537, -149.6070, 'M', 0, 0],

    // --- DÜNYACA ÜNLÜ KAPALI / TARİHİ HAVALİMANLARI ---
    ['TXL', 'EDDT', 'Berlin Tegel (Kapalı)', 'Berlin', 'DE', 52.5597, 13.2877, 'C', 2020, 1],
    ['THF', 'EDDI', 'Berlin Tempelhof (Kapalı)', 'Berlin', 'DE', 52.4730, 13.4039, 'C', 2008, 1],
    ['SXF', 'EDDB', 'Berlin Schönefeld (Kapalı/Birleşti)', 'Berlin', 'DE', 52.3800, 13.5225, 'C', 2020, 0],
    ['VHHX', 'VHHX', 'Kai Tak Havalimanı (Kapalı)', 'Hong Kong', 'HK', 22.3169, 114.2025, 'C', 1998, 1],
    ['LGAT', 'LGAT', 'Atina Ellinikon (Kapalı)', 'Atina', 'GR', 37.8906, 23.7294, 'C', 2001, 1],
    ['CGX', 'KCGX', 'Meigs Field (Kapalı)', 'Şikago', 'US', 41.8588, -87.6079, 'C', 2003, 1],
    ['DIA', 'OTBD', 'Doha Eski Uluslararası (Kapalı)', 'Doha', 'QA', 25.2611, 51.5651, 'C', 2014, 0],
    ['ENFB', 'ENFB', 'Oslo Fornebu (Kapalı)', 'Oslo', 'NO', 59.8958, 10.6172, 'C', 1998, 0],
    ['SEQU', 'SEQU', 'Quito Eski Mariscal Sucre (Kapalı)', 'Quito', 'EC', -0.1411, -78.4883, 'C', 2013, 0],
    ['EFHF', 'EFHF', 'Helsinki-Malmi (Kapalı)', 'Helsinki', 'FI', 60.2546, 25.0428, 'C', 2021, 0],
    ['VOBG', 'VOBG', 'HAL Eski Bengaluru (Kapalı)', 'Bengaluru', 'IN', 12.9500, 77.6682, 'C', 2008, 0],
    ['DHA', 'OEDR', 'Zahran / Dhahran Eski (Kapalı)', 'Zahran', 'SA', 26.2654, 50.1520, 'C', 1999, 0],
    ['SZD', 'EGSY', 'Sheffield City Airport (Kapalı)', 'Sheffield', 'GB', 53.3942, -1.3886, 'C', 2008, 0],
    ['MSE', 'EGMH', 'Manston Airport (Kapalı)', 'Kent', 'GB', 51.3422, 1.3461, 'C', 2014, 0],
    ['DSA', 'EGCN', 'Doncaster Sheffield (Kapalı)', 'Doncaster', 'GB', 53.4805, -1.0106, 'C', 2022, 0],
    ['FBF', 'KNYC', 'Floyd Bennett Field (Kapalı)', 'New York', 'US', 40.5910, -73.8906, 'C', 1971, 0]
  ];

  /* ------------------------------------------------------------------------
     Metin Normalleştirme ve Yardımcılar
     ------------------------------------------------------------------------ */

  function normalizeText(value) {
    if (!value) return '';
    return String(value)
      .replace(/İ/g, 'i')
      .replace(/I/g, 'i')
      .replace(/ı/g, 'i')
      .replace(/Ş/g, 's').replace(/ş/g, 's')
      .replace(/Ğ/g, 'g').replace(/ğ/g, 'g')
      .replace(/Ü/g, 'u').replace(/ü/g, 'u')
      .replace(/Ö/g, 'o').replace(/ö/g, 'o')
      .replace(/Ç/g, 'c').replace(/ç/g, 'c')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  function mapTypeCode(code) {
    if (code === 'L') return 'large_airport';
    if (code === 'M') return 'medium_airport';
    if (code === 'S') return 'small_airport';
    if (code === 'C') return 'closed';
    return String(code || 'small_airport');
  }

  function typePriority(airport) {
    if (!airport) return 0;
    if (airport.type === 'large_airport') return airport.popular ? 5 : 4;
    if (airport.type === 'medium_airport') return airport.popular ? 4 : 3;
    if (airport.closed || airport.type === 'closed') return airport.popular ? 3.5 : 2;
    if (airport.type === 'small_airport') return 1;
    return 0.5;
  }

  function getCountryNameTr(countryCode, fallback) {
    var cc = String(countryCode || '').toUpperCase();
    return COUNTRY_TR[cc] || fallback || cc || 'Bilinmiyor';
  }

  function getRegionFromCountry(countryCode, lat, lon) {
    var cc = String(countryCode || '').toUpperCase();
    if (REGION_BY_COUNTRY[cc]) return REGION_BY_COUNTRY[cc];
    // Ülke kodu yoksa koordinattan yaklaşık kıta tahmini
    if (lat >= 35.8 && lat <= 42.2 && lon >= 25.5 && lon <= 45.0) return 'TR';
    if (lat >= 35 && lon >= -25 && lon <= 45) return 'EU';
    if (lon < -30) return lat >= 10 ? 'NA' : 'SA';
    if (lat < 35 && lon >= -20 && lon <= 52) return 'AF';
    if (lat < -10 && lon >= 110) return 'OC';
    return 'AS';
  }

  function decorateAirport(raw) {
    var countryCode = String(raw.countryCode || '').toUpperCase();
    var type = raw.type || (raw.closed ? 'closed' : 'small_airport');
    var closed = Boolean(raw.closed || type === 'closed');
    var code = String(raw.code || raw.iata || raw.icao || '').trim().toUpperCase();
    var city = raw.city || raw.name || code;
    var country = raw.country || getCountryNameTr(countryCode);
    var region = raw.region || getRegionFromCountry(countryCode, raw.lat, raw.lon);

    var airport = {
      code: code,
      iata: raw.iata ? String(raw.iata).toUpperCase() : '',
      icao: raw.icao ? String(raw.icao).toUpperCase() : '',
      name: String(raw.name || code).trim(),
      city: String(city).trim(),
      country: country,
      countryCode: countryCode,
      region: region,
      lat: Number(raw.lat),
      lon: Number(raw.lon),
      type: type,
      closed: closed,
      closedYear: raw.closedYear ? Number(raw.closedYear) : null,
      popular: Boolean(raw.popular)
    };
    airport._q = normalizeText(
      airport.code + ' ' +
      airport.iata + ' ' +
      airport.icao + ' ' +
      airport.name + ' ' +
      airport.city + ' ' +
      airport.country
    );
    airport._codeNorm = normalizeText(airport.code);
    airport._cityNorm = normalizeText(airport.city);
    airport._nameNorm = normalizeText(airport.name);
    airport._rank = typePriority(airport);
    return airport;
  }

  function buildBuiltinAirports() {
    var list = [];
    for (var i = 0; i < BUILTIN_TUPLES.length; i += 1) {
      var t = BUILTIN_TUPLES[i];
      list.push(
        decorateAirport({
          code: t[0],
          iata: t[0].length === 3 ? t[0] : '',
          icao: t[1],
          name: t[2],
          city: t[3],
          countryCode: t[4],
          lat: t[5],
          lon: t[6],
          type: mapTypeCode(t[7]),
          closed: t[7] === 'C',
          closedYear: t[8] || null,
          popular: t[9] === 1
        })
      );
    }
    return list;
  }

  /* ------------------------------------------------------------------------
     Coğrafi Hesaplama & Uçuş Süresi Tahmini
     ------------------------------------------------------------------------ */

  var EARTH_RADIUS_KM = 6371;
  var DEG_TO_RAD = Math.PI / 180;
  var RAD_TO_DEG = 180 / Math.PI;

  function haversineKm(lat1, lon1, lat2, lon2) {
    var dLat = (lat2 - lat1) * DEG_TO_RAD;
    var dLon = (lon2 - lon1) * DEG_TO_RAD;
    var a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
    return EARTH_RADIUS_KM * c;
  }

  function bearingDeg(lat1, lon1, lat2, lon2) {
    var p1 = lat1 * DEG_TO_RAD;
    var p2 = lat2 * DEG_TO_RAD;
    var dL = (lon2 - lon1) * DEG_TO_RAD;
    var y = Math.sin(dL) * Math.cos(p2);
    var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dL);
    var deg = Math.atan2(y, x) * RAD_TO_DEG;
    return (deg + 360) % 360;
  }

  function interpolateGreatCircle(lat1, lon1, lat2, lon2, fraction) {
    var t = Math.max(0, Math.min(1, fraction));
    var p1 = lat1 * DEG_TO_RAD;
    var l1 = lon1 * DEG_TO_RAD;
    var p2 = lat2 * DEG_TO_RAD;
    var l2 = lon2 * DEG_TO_RAD;

    var distRad = haversineKm(lat1, lon1, lat2, lon2) / EARTH_RADIUS_KM;
    if (distRad < 1e-6) {
      return { lat: lat1, lon: lon1, heading: bearingDeg(lat1, lon1, lat2, lon2) };
    }

    var sinD = Math.sin(distRad);
    var A = Math.sin((1 - t) * distRad) / sinD;
    var B = Math.sin(t * distRad) / sinD;

    var x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
    var y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
    var z = A * Math.sin(p1) + B * Math.sin(p2);

    var lat = Math.atan2(z, Math.sqrt(x * x + y * y)) * RAD_TO_DEG;
    var lon = Math.atan2(y, x) * RAD_TO_DEG;
    var heading = t < 0.995
      ? bearingDeg(lat, lon, lat2, lon2)
      : bearingDeg(lat1, lon1, lat2, lon2);

    return { lat: lat, lon: lon, heading: heading };
  }

  function sampleRoutePoints(lat1, lon1, lat2, lon2, segments) {
    var count = Math.max(12, segments || 64);
    var pts = [];
    for (var i = 0; i <= count; i += 1) {
      var p = interpolateGreatCircle(lat1, lon1, lat2, lon2, i / count);
      pts.push([p.lat, p.lon]);
    }
    return pts;
  }

  // Kısa/orta/uzun mesafe gerçek blok uçuş süresi ortalaması (dakika)
  function estimateFlightMinutes(distKm) {
    var d = Math.max(0, Number(distKm) || 0);
    if (d < 25) return 20;
    if (d < 600) {
      return Math.max(22, Math.round(22 + d / 12.8));
    }
    return Math.round(26 + d / 13.7);
  }

  /* ------------------------------------------------------------------------
     IndexedDB Yardımcıları
     ------------------------------------------------------------------------ */

  function openDatabase() {
    return new Promise(function (resolve, reject) {
      if (!global.indexedDB) {
        reject(new Error('IndexedDB desteklenmiyor'));
        return;
      }
      var req = global.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function (event) {
        var db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = function () {
        resolve(req.result);
      };
      req.onerror = function () {
        reject(req.error || new Error('Veritabanı açılamadı'));
      };
    });
  }

  function saveDatasetToIDB(payload) {
    return openDatabase().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        var store = tx.objectStore(STORE_NAME);
        var req = store.put(payload, STORE_KEY);
        req.onsuccess = function () {
          resolve(true);
        };
        req.onerror = function () {
          reject(req.error || new Error('Veritabanı kaydı başarısız'));
        };
      });
    });
  }

  function loadDatasetFromIDB() {
    return openDatabase().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readonly');
        var store = tx.objectStore(STORE_NAME);
        var req = store.get(STORE_KEY);
        req.onsuccess = function () {
          resolve(req.result || null);
        };
        req.onerror = function () {
          reject(req.error || new Error('Veritabanı okuma başarısız'));
        };
      });
    });
  }

  function deleteDatasetFromIDB() {
    return openDatabase().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_NAME, 'readwrite');
        var store = tx.objectStore(STORE_NAME);
        var req = store.delete(STORE_KEY);
        req.onsuccess = function () {
          resolve(true);
        };
        req.onerror = function () {
          reject(req.error || new Error('Veritabanı silinemedi'));
        };
      });
    });
  }

  /* ------------------------------------------------------------------------
     CSV & JSON Ayrıştırıcı (OurAirports uyumlu, tırnak ve virgül güvenli)
     ------------------------------------------------------------------------ */

  function parseCsvLine(line) {
    var result = [];
    var current = '';
    var inQuotes = false;

    for (var i = 0; i < line.length; i += 1) {
      var ch = line.charAt(i);
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < line.length && line.charAt(i + 1) === '"') {
            current += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          current += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        result.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
    result.push(current);
    return result;
  }

  function parseOurAirportsCsv(csvText) {
    var lines = csvText.split(/\r?\n/);
    if (lines.length < 2) return [];

    var headers = parseCsvLine(lines[0]).map(function (h) {
      return h.trim().toLowerCase();
    });

    function colIndex(names) {
      for (var n = 0; n < names.length; n += 1) {
        var idx = headers.indexOf(names[n]);
        if (idx !== -1) return idx;
      }
      return -1;
    }

    var idxIdent = colIndex(['ident', 'code']);
    var idxType = colIndex(['type']);
    var idxName = colIndex(['name']);
    var idxLat = colIndex(['latitude_deg', 'lat', 'latitude']);
    var idxLon = colIndex(['longitude_deg', 'lon', 'lng', 'longitude']);
    var idxCountry = colIndex(['iso_country', 'countrycode', 'country']);
    var idxCity = colIndex(['municipality', 'city']);
    var idxIata = colIndex(['iata_code', 'iata']);
    var idxIcao = colIndex(['icao_code', 'gps_code', 'icao']);

    if (idxName === -1 || idxLat === -1 || idxLon === -1) {
      throw new Error('CSV sütunları tanınmadı (name, latitude_deg, longitude_deg gerekli).');
    }

    // Kompakt tuple dizisi: [code, icao, name, city, cc, lat, lon, typeCode, closedBool, iata]
    var tuples = [];
    for (var i = 1; i < lines.length; i += 1) {
      var line = lines[i];
      if (!line) continue;
      var cols = parseCsvLine(line);

      var lat = parseFloat(cols[idxLat]);
      var lon = parseFloat(cols[idxLon]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;

      var name = (cols[idxName] || '').trim();
      if (!name) continue;

      var rawType = idxType !== -1 ? (cols[idxType] || '').trim().toLowerCase() : 'small_airport';
      var isClosed = rawType === 'closed';

      var iata = idxIata !== -1 ? (cols[idxIata] || '').trim().toUpperCase() : '';
      var icao = idxIcao !== -1 ? (cols[idxIcao] || '').trim().toUpperCase() : '';
      var ident = idxIdent !== -1 ? (cols[idxIdent] || '').trim().toUpperCase() : '';
      var code = iata || icao || ident;
      if (!code) continue;

      // Heliportlardan yalnızca kodu/IATA'sı olanları tutarak şişmeyi önle
      if (rawType === 'heliport' && !iata && !icao) continue;

      var shortType = 'S';
      if (isClosed) shortType = 'C';
      else if (rawType === 'large_airport') shortType = 'L';
      else if (rawType === 'medium_airport') shortType = 'M';

      var cc = idxCountry !== -1 ? (cols[idxCountry] || '').trim().toUpperCase() : '';
      var city = idxCity !== -1 ? (cols[idxCity] || '').trim() : '';

      tuples.push([
        code,
        icao,
        name,
        city || name,
        cc,
        Math.round(lat * 10000) / 10000,
        Math.round(lon * 10000) / 10000,
        shortType,
        ident,
        iata
      ]);
    }
    return tuples;
  }

  function parseJsonAirports(jsonText) {
    var parsed = JSON.parse(jsonText);
    var arr = Array.isArray(parsed)
      ? parsed
      : (parsed && Array.isArray(parsed.airports) ? parsed.airports : []);
    if (!arr.length) {
      throw new Error('JSON dosyasında havalimanı listesi bulunamadı.');
    }

    var tuples = [];
    for (var i = 0; i < arr.length; i += 1) {
      var item = arr[i];
      if (!item || typeof item !== 'object') continue;
      var lat = Number(item.lat !== undefined ? item.lat : item.latitude_deg);
      var lon = Number(item.lon !== undefined ? item.lon : (item.lng !== undefined ? item.lng : item.longitude_deg));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      var code = String(item.code || item.iata || item.iata_code || item.icao || item.ident || '').trim().toUpperCase();
      var name = String(item.name || code).trim();
      if (!code || !name) continue;
      var closed = Boolean(item.closed || item.type === 'closed');
      var t = closed ? 'C' : (item.type === 'large_airport' ? 'L' : (item.type === 'medium_airport' ? 'M' : 'S'));
      tuples.push([
        code,
        String(item.icao || item.icao_code || '').toUpperCase(),
        name,
        String(item.city || item.municipality || name).trim(),
        String(item.countryCode || item.iso_country || '').toUpperCase(),
        Math.round(lat * 10000) / 10000,
        Math.round(lon * 10000) / 10000,
        t,
        String(item.ident || code).toUpperCase(),
        String(item.iata || item.iata_code || '').toUpperCase()
      ]);
    }
    return tuples;
  }

  /* ------------------------------------------------------------------------
     Durum ve İndeks Yönetimi
     ------------------------------------------------------------------------ */

  var builtinAirports = buildBuiltinAirports();
  var airports = builtinAirports.slice();
  var byCode = new Map();
  var statsCache = null;
  var dbMeta = {
    source: 'builtin',
    updatedAt: null
  };

  function rebuildIndex(list) {
    airports = list;
    byCode = new Map();
    var openCount = 0;
    var closedCount = 0;
    var largeCount = 0;
    var mediumCount = 0;
    var smallCount = 0;
    var countrySet = new Set();

    for (var i = 0; i < airports.length; i += 1) {
      var a = airports[i];
      if (!byCode.has(a.code)) {
        byCode.set(a.code, a);
      }
      if (a.closed) closedCount += 1;
      else openCount += 1;
      if (a.type === 'large_airport') largeCount += 1;
      else if (a.type === 'medium_airport') mediumCount += 1;
      else if (!a.closed) smallCount += 1;
      if (a.countryCode) countrySet.add(a.countryCode);
    }

    statsCache = {
      total: airports.length,
      open: openCount,
      closed: closedCount,
      large: largeCount,
      medium: mediumCount,
      small: smallCount,
      countries: countrySet.size,
      source: dbMeta.source,
      updatedAt: dbMeta.updatedAt
    };
  }

  function mergeExternalTuples(tuples) {
    var merged = builtinAirports.slice();
    var usedCodes = new Set();
    var usedIcaos = new Set();

    for (var b = 0; b < builtinAirports.length; b += 1) {
      usedCodes.add(builtinAirports[b].code);
      if (builtinAirports[b].icao) usedIcaos.add(builtinAirports[b].icao);
    }

    for (var i = 0; i < tuples.length; i += 1) {
      var t = tuples[i];
      var code = t[0];
      var icao = t[1];
      var name = t[2];
      var city = t[3];
      var cc = t[4];
      var lat = t[5];
      var lon = t[6];
      var shortType = t[7];
      var ident = t[8];
      var iata = t[9];

      // Yerleşik Türkçe/kapalı küratör kayıtlarını ezme
      if (icao && usedIcaos.has(icao)) continue;
      if (usedCodes.has(code)) {
        if (ident && !usedCodes.has(ident)) {
          code = ident;
        } else {
          continue;
        }
      }
      usedCodes.add(code);
      if (icao) usedIcaos.add(icao);

      merged.push(
        decorateAirport({
          code: code,
          iata: iata,
          icao: icao,
          name: name,
          city: city,
          countryCode: cc,
          lat: lat,
          lon: lon,
          type: mapTypeCode(shortType),
          closed: shortType === 'C',
          closedYear: null,
          popular: false
        })
      );
    }

    return merged;
  }

  function emitUpdated() {
    if (typeof global.dispatchEvent === 'function') {
      global.dispatchEvent(new CustomEvent('ff:airports-updated', { detail: getStats() }));
    }
  }

  rebuildIndex(builtinAirports.slice());

  /* ------------------------------------------------------------------------
     Dışa Açık API İşlevleri
     ------------------------------------------------------------------------ */

  var readyPromise = (function initCache() {
    return loadDatasetFromIDB()
      .then(function (saved) {
        if (saved && Array.isArray(saved.tuples) && saved.tuples.length > 0) {
          dbMeta.source = saved.source || 'global-cache';
          dbMeta.updatedAt = saved.updatedAt || null;
          rebuildIndex(mergeExternalTuples(saved.tuples));
          emitUpdated();
        }
        return getStats();
      })
      .catch(function () {
        return getStats();
      });
  })();

  function getStats() {
    return statsCache ? Object.assign({}, statsCache) : {
      total: airports.length,
      open: airports.length,
      closed: 0,
      large: 0,
      medium: 0,
      small: 0,
      countries: 0,
      source: dbMeta.source,
      updatedAt: dbMeta.updatedAt
    };
  }

  function getAll() {
    return airports;
  }

  function getByCode(code) {
    if (!code) return null;
    var up = String(code).trim().toUpperCase();
    return byCode.get(up) || null;
  }

  function getPopularOnboardingList(region, includeClosed, limit) {
    var max = limit || 60;
    var out = [];
    for (var i = 0; i < builtinAirports.length; i += 1) {
      var a = builtinAirports[i];
      if (region === 'CLOSED') {
        if (!a.closed) continue;
      } else {
        if (!includeClosed && a.closed) continue;
        if (region && region !== 'ALL' && a.region !== region) continue;
        if (region === 'ALL' && !a.popular) continue;
      }
      out.push(a);
    }
    out.sort(function (x, y) {
      if (x.region === 'TR' && y.region !== 'TR' && region === 'ALL') return -1;
      if (y.region === 'TR' && x.region !== 'TR' && region === 'ALL') return 1;
      return y._rank - x._rank;
    });
    return out.slice(0, max);
  }

  function search(query, options) {
    var opts = options || {};
    var q = normalizeText(query);
    var region = opts.region || 'ALL';
    var includeClosed = opts.includeClosed !== false;
    var limit = opts.limit || 70;

    if (!q && opts.onboarding) {
      return getPopularOnboardingList(region, includeClosed, limit);
    }

    var matches = [];
    var isBigDataset = airports.length > 5000;

    for (var i = 0; i < airports.length; i += 1) {
      var a = airports[i];
      if (region === 'CLOSED') {
        if (!a.closed) continue;
      } else {
        if (!includeClosed && a.closed) continue;
        if (region !== 'ALL' && a.region !== region) continue;
      }

      var score = 0;
      if (!q) {
        score = a._rank * 10 + (a.region === 'TR' ? 6 : 0);
        if (isBigDataset && score < 20 && region !== 'CLOSED') continue;
      } else {
        if (a._codeNorm === q) score = 200;
        else if (a._codeNorm.indexOf(q) === 0) score = 150;
        else if (a._cityNorm === q) score = 130;
        else if (a._cityNorm.indexOf(q) === 0) score = 110;
        else if (a._nameNorm.indexOf(q) === 0) score = 95;
        else if (a._q.indexOf(q) !== -1) score = 60;
        else continue;
        score += a._rank * 4;
      }

      matches.push({ airport: a, score: score });
      // Çok büyük veri setlerinde sorgusuz taramayı hızlandır
      if (!q && matches.length > 900) break;
    }

    matches.sort(function (x, y) {
      if (y.score !== x.score) return y.score - x.score;
      return x.airport.code.localeCompare(y.airport.code);
    });

    var out = [];
    for (var j = 0; j < matches.length && j < limit; j += 1) {
      out.push(matches[j].airport);
    }
    return out;
  }

  function findNearest(lat, lon, options) {
    var opts = options || {};
    var includeClosed = opts.includeClosed !== false;
    var best = null;
    var bestDist = Infinity;

    for (var i = 0; i < airports.length; i += 1) {
      var a = airports[i];
      if (!includeClosed && a.closed) continue;
      // Büyük veri setinde önce kaba enlem/boylam elemesi
      if (Math.abs(a.lat - lat) > 8 && bestDist < 600) continue;
      var d = haversineKm(lat, lon, a.lat, a.lon);
      if (d < bestDist) {
        bestDist = d;
        best = a;
      }
    }

    return best ? { airport: best, distanceKm: bestDist } : null;
  }

  function findByDuration(origin, targetMinutes, options) {
    if (!origin) return { items: [], tolerance: 0 };
    var opts = options || {};
    var target = Math.max(20, Number(targetMinutes) || 45);
    var includeClosed = opts.includeClosed !== false;
    var onlyClosed = Boolean(opts.onlyClosed);
    var undiscoveredOnly = Boolean(opts.undiscoveredOnly);
    var isDiscoveredFn = typeof opts.isDiscoveredFn === 'function' ? opts.isDiscoveredFn : null;
    var limit = opts.limit || 28;

    var baseTol = target <= 60 ? 12 : (target <= 180 ? 18 : 28);
    var tolerances = [baseTol, baseTol * 2, baseTol * 3.5, 999];
    var bestMatches = [];
    var usedTol = baseTol;

    for (var tIdx = 0; tIdx < tolerances.length; tIdx += 1) {
      var tol = tolerances[tIdx];
      var found = [];

      for (var i = 0; i < airports.length; i += 1) {
        var a = airports[i];
        if (a.code === origin.code) continue;
        if (onlyClosed && !a.closed) continue;
        if (!onlyClosed && !includeClosed && a.closed) continue;
        if (undiscoveredOnly && isDiscoveredFn && isDiscoveredFn(a)) continue;

        var dist = haversineKm(origin.lat, origin.lon, a.lat, a.lon);
        if (dist < 40) continue;
        var mins = estimateFlightMinutes(dist);
        var diff = Math.abs(mins - target);
        if (diff <= tol) {
          found.push({
            airport: a,
            distanceKm: dist,
            minutes: mins,
            diff: diff,
            sortScore: diff - a._rank * 1.4
          });
        }
      }

      if (found.length >= 6 || tIdx === tolerances.length - 1) {
        found.sort(function (x, y) {
          if (Math.abs(x.sortScore - y.sortScore) > 0.01) return x.sortScore - y.sortScore;
          return x.diff - y.diff;
        });
        bestMatches = found.slice(0, limit);
        usedTol = tol;
        break;
      }
    }

    return { items: bestMatches, tolerance: usedTol };
  }

  function getInBounds(bounds, options) {
    var opts = options || {};
    var maxPoints = opts.maxPoints || 200;
    var includeClosed = opts.includeClosed !== false;
    var alwaysInclude = opts.alwaysIncludeCodes || new Set();
    var zoom = Number(opts.zoom || 4);

    var south = bounds.south;
    var north = bounds.north;
    var west = bounds.west;
    var east = bounds.east;
    var spansAll = (east - west) >= 340;

    var chosen = [];
    var bucketLarge = [];
    var bucketMedium = [];
    var bucketClosed = [];
    var bucketSmall = [];

    for (var i = 0; i < airports.length; i += 1) {
      var a = airports[i];
      if (!alwaysInclude.has(a.code)) {
        if (!includeClosed && a.closed) continue;
        if (a.lat < south || a.lat > north) continue;
        if (!spansAll && (a.lon < west || a.lon > east)) continue;
      } else {
        chosen.push(a);
        continue;
      }

      if (a.type === 'large_airport') bucketLarge.push(a);
      else if (a.closed) bucketClosed.push(a);
      else if (a.type === 'medium_airport') bucketMedium.push(a);
      else if (zoom >= 6) bucketSmall.push(a);
    }

    // Görünümdeki meydan sayısını telefon hızı için dengeli tut
    function pushFrom(bucket) {
      if (chosen.length >= maxPoints || !bucket.length) return;
      var remain = maxPoints - chosen.length;
      if (bucket.length <= remain) {
        for (var j = 0; j < bucket.length; j += 1) chosen.push(bucket[j]);
        return;
      }
      var step = bucket.length / remain;
      for (var k = 0; k < remain; k += 1) {
        chosen.push(bucket[Math.floor(k * step)]);
      }
    }

    pushFrom(bucketLarge);
    if (zoom >= 4) pushFrom(bucketClosed);
    if (zoom >= 4) pushFrom(bucketMedium);
    if (zoom >= 6) pushFrom(bucketSmall);

    return chosen;
  }

  function downloadFullDatabase(onProgress) {
    var report = typeof onProgress === 'function' ? onProgress : function () {};
    report('Küresel havalimanı verisi indiriliyor...');

    function tryFetch(index) {
      if (index >= REMOTE_CSV_URLS.length) {
        return Promise.reject(new Error('Çevrimiçi veri kaynağına ulaşılamadı. CSV/JSON dosyasını elle yükleyebilirsin.'));
      }
      return fetch(REMOTE_CSV_URLS[index], { mode: 'cors', cache: 'no-store' })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          report('Veri ayrıştırılıyor...');
          return res.text();
        })
        .catch(function () {
          return tryFetch(index + 1);
        });
    }

    return tryFetch(0).then(function (csvText) {
      var tuples = parseOurAirportsCsv(csvText);
      if (tuples.length < 1000) {
        throw new Error('İndirilen veri beklenenden küçük.');
      }
      report('Cihaz belleğine kaydediliyor (' + tuples.length.toLocaleString('tr-TR') + ' kayıt)...');
      var nowIso = new Date().toISOString();
      var payload = {
        source: 'ourairports',
        updatedAt: nowIso,
        tuples: tuples
      };
      return saveDatasetToIDB(payload).then(function () {
        dbMeta.source = 'ourairports';
        dbMeta.updatedAt = nowIso;
        rebuildIndex(mergeExternalTuples(tuples));
        emitUpdated();
        return getStats();
      });
    });
  }

  function importFromText(text, fileName) {
    var lower = String(fileName || '').toLowerCase();
    var tuples;
    if (lower.endsWith('.json') || text.trim().charAt(0) === '[' || text.trim().charAt(0) === '{') {
      tuples = parseJsonAirports(text);
    } else {
      tuples = parseOurAirportsCsv(text);
    }
    if (!tuples.length) {
      throw new Error('Dosyadan geçerli havalimanı okunamadı.');
    }
    var nowIso = new Date().toISOString();
    var payload = {
      source: 'file:' + (fileName || 'custom'),
      updatedAt: nowIso,
      tuples: tuples
    };
    return saveDatasetToIDB(payload).then(function () {
      dbMeta.source = payload.source;
      dbMeta.updatedAt = nowIso;
      rebuildIndex(mergeExternalTuples(tuples));
      emitUpdated();
      return getStats();
    });
  }

  function resetDatabase() {
    return deleteDatasetFromIDB()
      .catch(function () { return false; })
      .then(function () {
        dbMeta.source = 'builtin';
        dbMeta.updatedAt = null;
        rebuildIndex(builtinAirports.slice());
        emitUpdated();
        return getStats();
      });
  }

  global.FocusAirports = {
    ready: readyPromise,
    REGION_LABELS: REGION_LABELS,
    normalizeText: normalizeText,
    getCountryNameTr: getCountryNameTr,
    haversineKm: haversineKm,
    bearingDeg: bearingDeg,
    interpolateGreatCircle: interpolateGreatCircle,
    sampleRoutePoints: sampleRoutePoints,
    estimateFlightMinutes: estimateFlightMinutes,
    getAll: getAll,
    getByCode: getByCode,
    getStats: getStats,
    search: search,
    findNearest: findNearest,
    findByDuration: findByDuration,
    getInBounds: getInBounds,
    downloadFullDatabase: downloadFullDatabase,
    importFromText: importFromText,
    resetDatabase: resetDatabase
  };
})(window);
