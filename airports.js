/* ==========================================================================
   Focus Flight PWA — Küresel Havalimanı Veritabanı (airports.js)
   175 uluslararası havalimanı (EU, AS, NA, SA, AF, OC) + arama ve GPS araçları
   ========================================================================== */

(function (global) {
  'use strict';

  const REGIONS = Object.freeze({
    ALL: 'Tümü',
    EU: 'Avrupa',
    AS: 'Asya',
    NA: 'K. Amerika',
    SA: 'G. Amerika',
    AF: 'Afrika',
    OC: 'Okyanusya'
  });

  // [code, name, city, country, cc, lat, lng, region]
  const RAW_AIRPORTS = [
    // --- Avrupa & Türkiye (EU) — 62 meydan ---
    ['IST', 'İstanbul Havalimanı', 'İstanbul', 'Türkiye', 'TR', 41.2753, 28.7519, 'EU'],
    ['SAW', 'Sabiha Gökçen Havalimanı', 'İstanbul', 'Türkiye', 'TR', 40.8986, 29.3092, 'EU'],
    ['ESB', 'Esenboğa Havalimanı', 'Ankara', 'Türkiye', 'TR', 40.1281, 32.9951, 'EU'],
    ['ADB', 'Adnan Menderes Havalimanı', 'İzmir', 'Türkiye', 'TR', 38.2924, 27.1570, 'EU'],
    ['AYT', 'Antalya Havalimanı', 'Antalya', 'Türkiye', 'TR', 36.8987, 30.8005, 'EU'],
    ['BJV', 'Milas-Bodrum Havalimanı', 'Muğla', 'Türkiye', 'TR', 37.2506, 27.6643, 'EU'],
    ['DLM', 'Dalaman Havalimanı', 'Muğla', 'Türkiye', 'TR', 36.7131, 28.7925, 'EU'],
    ['TZX', 'Trabzon Havalimanı', 'Trabzon', 'Türkiye', 'TR', 40.9951, 39.7897, 'EU'],
    ['NAV', 'Kapadokya Havalimanı', 'Nevşehir', 'Türkiye', 'TR', 38.7719, 34.5346, 'EU'],
    ['GZT', 'Gaziantep Havalimanı', 'Gaziantep', 'Türkiye', 'TR', 36.9472, 37.4787, 'EU'],
    ['COV', 'Çukurova Uluslararası Havalimanı', 'Mersin / Adana', 'Türkiye', 'TR', 36.8975, 35.0669, 'EU'],

    ['LHR', 'Heathrow', 'Londra', 'Birleşik Krallık', 'GB', 51.4700, -0.4543, 'EU'],
    ['LGW', 'Gatwick', 'Londra', 'Birleşik Krallık', 'GB', 51.1537, -0.1821, 'EU'],
    ['MAN', 'Manchester', 'Manchester', 'Birleşik Krallık', 'GB', 53.3537, -2.2750, 'EU'],
    ['EDI', 'Edinburgh', 'Edinburgh', 'Birleşik Krallık', 'GB', 55.9508, -3.3615, 'EU'],
    ['DUB', 'Dublin', 'Dublin', 'İrlanda', 'IE', 53.4213, -6.2701, 'EU'],
    ['CDG', 'Charles de Gaulle', 'Paris', 'Fransa', 'FR', 49.0097, 2.5479, 'EU'],
    ['ORY', 'Orly', 'Paris', 'Fransa', 'FR', 48.7262, 2.3652, 'EU'],
    ['NCE', 'Nice Côte d\'Azur', 'Nice', 'Fransa', 'FR', 43.6584, 7.2159, 'EU'],
    ['LYS', 'Lyon-Saint Exupéry', 'Lyon', 'Fransa', 'FR', 45.7256, 5.0811, 'EU'],
    ['AMS', 'Schiphol', 'Amsterdam', 'Hollanda', 'NL', 52.3105, 4.7683, 'EU'],
    ['BRU', 'Brüksel Havalimanı', 'Brüksel', 'Belçika', 'BE', 50.9014, 4.4844, 'EU'],
    ['FRA', 'Frankfurt', 'Frankfurt', 'Almanya', 'DE', 50.0379, 8.5622, 'EU'],
    ['MUC', 'Münih', 'Münih', 'Almanya', 'DE', 48.3538, 11.7861, 'EU'],
    ['BER', 'Berlin Brandenburg', 'Berlin', 'Almanya', 'DE', 52.3667, 13.5033, 'EU'],
    ['HAM', 'Hamburg', 'Hamburg', 'Almanya', 'DE', 53.6304, 9.9882, 'EU'],
    ['DUS', 'Düsseldorf', 'Düsseldorf', 'Almanya', 'DE', 51.2895, 6.7668, 'EU'],
    ['ZRH', 'Zürih', 'Zürih', 'İsviçre', 'CH', 47.4647, 8.5492, 'EU'],
    ['GVA', 'Cenevre', 'Cenevre', 'İsviçre', 'CH', 46.2381, 6.1090, 'EU'],
    ['VIE', 'Viyana', 'Viyana', 'Avusturya', 'AT', 48.1103, 16.5697, 'EU'],
    ['PRG', 'Václav Havel', 'Prag', 'Çekya', 'CZ', 50.1008, 14.2600, 'EU'],
    ['BUD', 'Ferenc Liszt', 'Budapeşte', 'Macaristan', 'HU', 47.4399, 19.2619, 'EU'],
    ['WAW', 'Chopin', 'Varşova', 'Polonya', 'PL', 52.1657, 20.9671, 'EU'],
    ['KRK', 'John Paul II', 'Krakow', 'Polonya', 'PL', 50.0777, 19.7848, 'EU'],
    ['CPH', 'Kopenhag', 'Kopenhag', 'Danimarka', 'DK', 55.6180, 12.6508, 'EU'],
    ['ARN', 'Arlanda', 'Stockholm', 'İsveç', 'SE', 59.6519, 17.9186, 'EU'],
    ['OSL', 'Gardermoen', 'Oslo', 'Norveç', 'NO', 60.1939, 11.1004, 'EU'],
    ['TOS', 'Tromsø', 'Tromsø', 'Norveç', 'NO', 69.6833, 18.9189, 'EU'],
    ['HEL', 'Helsinki-Vantaa', 'Helsinki', 'Finlandiya', 'FI', 60.3172, 24.9633, 'EU'],
    ['KEF', 'Keflavík', 'Reykjavik', 'İzlanda', 'IS', 63.9850, -22.6056, 'EU'],
    ['MAD', 'Adolfo Suárez Barajas', 'Madrid', 'İspanya', 'ES', 40.4983, -3.5676, 'EU'],
    ['BCN', 'El Prat', 'Barselona', 'İspanya', 'ES', 41.2974, 2.0833, 'EU'],
    ['AGP', 'Málaga-Costa del Sol', 'Malaga', 'İspanya', 'ES', 36.6749, -4.4991, 'EU'],
    ['PMI', 'Palma de Mallorca', 'Palma', 'İspanya', 'ES', 39.5517, 2.7388, 'EU'],
    ['LIS', 'Humberto Delgado', 'Lizbon', 'Portekiz', 'PT', 38.7742, -9.1342, 'EU'],
    ['OPO', 'Francisco Sá Carneiro', 'Porto', 'Portekiz', 'PT', 41.2481, -8.6814, 'EU'],
    ['FCO', 'Fiumicino', 'Roma', 'İtalya', 'IT', 41.8003, 12.2389, 'EU'],
    ['MXP', 'Malpensa', 'Milano', 'İtalya', 'IT', 45.6301, 8.7231, 'EU'],
    ['VCE', 'Marco Polo', 'Venedik', 'İtalya', 'IT', 45.5053, 12.3519, 'EU'],
    ['NAP', 'Napoli', 'Napoli', 'İtalya', 'IT', 40.8860, 14.2908, 'EU'],
    ['ATH', 'Eleftherios Venizelos', 'Atina', 'Yunanistan', 'GR', 37.9364, 23.9445, 'EU'],
    ['JTR', 'Santorini', 'Santorini', 'Yunanistan', 'GR', 36.3992, 25.4793, 'EU'],
    ['MLA', 'Malta', 'Valletta', 'Malta', 'MT', 35.8575, 14.4775, 'EU'],
    ['BEG', 'Nikola Tesla', 'Belgrad', 'Sırbistan', 'RS', 44.8184, 20.3091, 'EU'],
    ['OTP', 'Henri Coandă', 'Bükreş', 'Romanya', 'RO', 44.5711, 26.0850, 'EU'],
    ['SOF', 'Sofya', 'Sofya', 'Bulgaristan', 'BG', 42.6952, 23.4062, 'EU'],
    ['ZAG', 'Zagreb', 'Zagreb', 'Hırvatistan', 'HR', 45.7429, 16.0688, 'EU'],
    ['DBV', 'Dubrovnik', 'Dubrovnik', 'Hırvatistan', 'HR', 42.5614, 18.2682, 'EU'],
    ['SJJ', 'Saraybosna', 'Saraybosna', 'Bosna-Hersek', 'BA', 43.8246, 18.3315, 'EU'],
    ['SVO', 'Şeremetyevo', 'Moskova', 'Rusya', 'RU', 55.9726, 37.4146, 'EU'],
    ['LED', 'Pulkovo', 'Sankt-Peterburg', 'Rusya', 'RU', 59.8003, 30.2625, 'EU'],
    ['KBP', 'Boryspil', 'Kiev', 'Ukrayna', 'UA', 50.3450, 30.8947, 'EU'],

    // --- Asya & Orta Doğu (AS) — 44 meydan ---
    ['DXB', 'Dubai Uluslararası', 'Dubai', 'BAE', 'AE', 25.2532, 55.3657, 'AS'],
    ['AUH', 'Zayed Uluslararası', 'Abu Dabi', 'BAE', 'AE', 24.4330, 54.6511, 'AS'],
    ['DOH', 'Hamad Uluslararası', 'Doha', 'Katar', 'QA', 25.2731, 51.6081, 'AS'],
    ['RUH', 'Kral Halid', 'Riyad', 'Suudi Arabistan', 'SA', 24.9576, 46.6988, 'AS'],
    ['JED', 'Kral Abdülaziz', 'Cidde', 'Suudi Arabistan', 'SA', 21.6796, 39.1565, 'AS'],
    ['MCT', 'Maskat', 'Maskat', 'Umman', 'OM', 23.5933, 58.2844, 'AS'],
    ['AMM', 'Queen Alia', 'Amman', 'Ürdün', 'JO', 31.7226, 35.9932, 'AS'],
    ['TLV', 'Ben Gurion', 'Tel Aviv', 'İsrail', 'IL', 32.0055, 34.8854, 'AS'],
    ['GYD', 'Haydar Aliyev', 'Bakü', 'Azerbaycan', 'AZ', 40.4675, 50.0467, 'AS'],
    ['TBS', 'Tiflis', 'Tiflis', 'Gürcistan', 'GE', 41.6692, 44.9547, 'AS'],
    ['EVN', 'Zvartnots', 'Erivan', 'Ermenistan', 'AM', 40.1473, 44.3959, 'AS'],
    ['TAS', 'Taşkent', 'Taşkent', 'Özbekistan', 'UZ', 41.2579, 69.2812, 'AS'],
    ['ALA', 'Almatı', 'Almatı', 'Kazakistan', 'KZ', 43.3521, 77.0405, 'AS'],
    ['NQZ', 'Nursultan Nazarbayev', 'Astana', 'Kazakistan', 'KZ', 51.0222, 71.4669, 'AS'],
    ['DEL', 'Indira Gandhi', 'Yeni Delhi', 'Hindistan', 'IN', 28.5562, 77.1000, 'AS'],
    ['BOM', 'Chhatrapati Shivaji', 'Mumbai', 'Hindistan', 'IN', 19.0896, 72.8656, 'AS'],
    ['BLR', 'Kempegowda', 'Bengaluru', 'Hindistan', 'IN', 13.1986, 77.7066, 'AS'],
    ['CMB', 'Bandaranaike', 'Kolombo', 'Sri Lanka', 'LK', 7.1808, 79.8841, 'AS'],
    ['MLE', 'Velana', 'Malé', 'Maldivler', 'MV', 4.1918, 73.5291, 'AS'],
    ['KTM', 'Tribhuvan', 'Katmandu', 'Nepal', 'NP', 27.6966, 85.3591, 'AS'],
    ['BKK', 'Suvarnabhumi', 'Bangkok', 'Tayland', 'TH', 13.6900, 100.7501, 'AS'],
    ['HKT', 'Phuket', 'Phuket', 'Tayland', 'TH', 8.1132, 98.3169, 'AS'],
    ['SIN', 'Changi', 'Singapur', 'Singapur', 'SG', 1.3644, 103.9915, 'AS'],
    ['KUL', 'Kuala Lumpur', 'Kuala Lumpur', 'Malezya', 'MY', 2.7456, 101.7072, 'AS'],
    ['CGK', 'Soekarno-Hatta', 'Cakarta', 'Endonezya', 'ID', -6.1256, 106.6559, 'AS'],
    ['DPS', 'Ngurah Rai', 'Bali', 'Endonezya', 'ID', -8.7482, 115.1672, 'AS'],
    ['SGN', 'Tan Son Nhat', 'Ho Chi Minh City', 'Vietnam', 'VN', 10.8188, 106.6519, 'AS'],
    ['HAN', 'Noi Bai', 'Hanoi', 'Vietnam', 'VN', 21.2212, 105.8072, 'AS'],
    ['MNL', 'Ninoy Aquino', 'Manila', 'Filipinler', 'PH', 14.5086, 121.0198, 'AS'],
    ['HKG', 'Hong Kong', 'Hong Kong', 'Hong Kong', 'HK', 22.3080, 113.9185, 'AS'],
    ['TPE', 'Taoyuan', 'Taipei', 'Tayvan', 'TW', 25.0777, 121.2328, 'AS'],
    ['PEK', 'Capital', 'Pekin', 'Çin', 'CN', 40.0799, 116.6031, 'AS'],
    ['PKX', 'Daxing', 'Pekin', 'Çin', 'CN', 39.5098, 116.4105, 'AS'],
    ['PVG', 'Pudong', 'Şanghay', 'Çin', 'CN', 31.1443, 121.8083, 'AS'],
    ['CAN', 'Baiyun', 'Guangzhou', 'Çin', 'CN', 23.3924, 113.2988, 'AS'],
    ['CTU', 'Shuangliu', 'Chengdu', 'Çin', 'CN', 30.5785, 103.9471, 'AS'],
    ['ICN', 'Incheon', 'Seul', 'Güney Kore', 'KR', 37.4602, 126.4407, 'AS'],
    ['PUS', 'Gimhae', 'Busan', 'Güney Kore', 'KR', 35.1795, 128.9382, 'AS'],
    ['HND', 'Haneda', 'Tokyo', 'Japonya', 'JP', 35.5494, 139.7798, 'AS'],
    ['NRT', 'Narita', 'Tokyo', 'Japonya', 'JP', 35.7720, 140.3929, 'AS'],
    ['KIX', 'Kansai', 'Osaka', 'Japonya', 'JP', 34.4320, 135.2304, 'AS'],
    ['CTS', 'New Chitose', 'Sapporo', 'Japonya', 'JP', 42.7752, 141.6923, 'AS'],
    ['UBN', 'Chinggis Khaan', 'Ulanbatur', 'Moğolistan', 'MN', 47.6469, 106.8198, 'AS'],
    ['OVB', 'Tolmachevo', 'Novosibirsk', 'Rusya', 'RU', 55.0126, 82.6507, 'AS'],

    // --- Kuzey & Orta Amerika (NA) — 29 meydan ---
    ['JFK', 'John F. Kennedy', 'New York', 'ABD', 'US', 40.6413, -73.7781, 'NA'],
    ['EWR', 'Newark Liberty', 'Newark / NY', 'ABD', 'US', 40.6895, -74.1745, 'NA'],
    ['BOS', 'Logan', 'Boston', 'ABD', 'US', 42.3656, -71.0096, 'NA'],
    ['IAD', 'Dulles', 'Washington D.C.', 'ABD', 'US', 38.9531, -77.4565, 'NA'],
    ['MIA', 'Miami', 'Miami', 'ABD', 'US', 25.7959, -80.2870, 'NA'],
    ['ATL', 'Hartsfield-Jackson', 'Atlanta', 'ABD', 'US', 33.6407, -84.4277, 'NA'],
    ['ORD', 'O\'Hare', 'Chicago', 'ABD', 'US', 41.9742, -87.9073, 'NA'],
    ['DFW', 'Dallas/Fort Worth', 'Dallas', 'ABD', 'US', 32.8998, -97.0403, 'NA'],
    ['IAH', 'George Bush', 'Houston', 'ABD', 'US', 29.9902, -95.3368, 'NA'],
    ['DEN', 'Denver', 'Denver', 'ABD', 'US', 39.8561, -104.6737, 'NA'],
    ['PHX', 'Sky Harbor', 'Phoenix', 'ABD', 'US', 33.4373, -112.0078, 'NA'],
    ['LAS', 'Harry Reid', 'Las Vegas', 'ABD', 'US', 36.0840, -115.1537, 'NA'],
    ['LAX', 'Los Angeles', 'Los Angeles', 'ABD', 'US', 33.9416, -118.4085, 'NA'],
    ['SFO', 'San Francisco', 'San Francisco', 'ABD', 'US', 37.6213, -122.3790, 'NA'],
    ['SEA', 'Seattle-Tacoma', 'Seattle', 'ABD', 'US', 47.4502, -122.3088, 'NA'],
    ['ANC', 'Ted Stevens', 'Anchorage', 'ABD', 'US', 61.1743, -149.9964, 'NA'],
    ['HNL', 'Daniel K. Inouye', 'Honolulu', 'ABD', 'US', 21.3187, -157.9225, 'NA'],
    ['YYZ', 'Pearson', 'Toronto', 'Kanada', 'CA', 43.6777, -79.6248, 'NA'],
    ['YUL', 'Trudeau', 'Montreal', 'Kanada', 'CA', 45.4706, -73.7408, 'NA'],
    ['YVR', 'Vancouver', 'Vancouver', 'Kanada', 'CA', 49.1967, -123.1815, 'NA'],
    ['YYC', 'Calgary', 'Calgary', 'Kanada', 'CA', 51.1215, -114.0076, 'NA'],
    ['MEX', 'Benito Juárez', 'Mexico City', 'Meksika', 'MX', 19.4361, -99.0719, 'NA'],
    ['CUN', 'Cancún', 'Cancún', 'Meksika', 'MX', 21.0365, -86.8771, 'NA'],
    ['PTY', 'Tocumen', 'Panama City', 'Panama', 'PA', 9.0714, -79.3835, 'NA'],
    ['SJO', 'Juan Santamaría', 'San José', 'Kosta Rika', 'CR', 9.9939, -84.2088, 'NA'],
    ['HAV', 'José Martí', 'Havana', 'Küba', 'CU', 22.9892, -82.4091, 'NA'],
    ['NAS', 'Lynden Pindling', 'Nassau', 'Bahamalar', 'BS', 25.0390, -77.4662, 'NA'],
    ['PUJ', 'Punta Cana', 'Punta Cana', 'Dominik Cum.', 'DO', 18.5674, -68.3634, 'NA'],
    ['GOH', 'Nuuk', 'Nuuk', 'Grönland', 'GL', 64.1909, -51.6781, 'NA'],

    // --- Güney Amerika (SA) — 13 meydan ---
    ['GRU', 'Guarulhos', 'São Paulo', 'Brezilya', 'BR', -23.4356, -46.4731, 'SA'],
    ['GIG', 'Galeão', 'Rio de Janeiro', 'Brezilya', 'BR', -22.8099, -43.2505, 'SA'],
    ['BSB', 'Juscelino Kubitschek', 'Brasília', 'Brezilya', 'BR', -15.8697, -47.9172, 'SA'],
    ['EZE', 'Ministro Pistarini', 'Buenos Aires', 'Arjantin', 'AR', -34.8222, -58.5358, 'SA'],
    ['USH', 'Malvinas Argentinas', 'Ushuaia', 'Arjantin', 'AR', -54.8433, -68.2958, 'SA'],
    ['SCL', 'Arturo Merino Benítez', 'Santiago', 'Şili', 'CL', -33.3930, -70.7858, 'SA'],
    ['IPC', 'Mataveri', 'Paskalya Adası', 'Şili', 'CL', -27.1648, -109.4218, 'SA'],
    ['LIM', 'Jorge Chávez', 'Lima', 'Peru', 'PE', -12.0219, -77.1143, 'SA'],
    ['CUZ', 'Alejandro Velasco Astete', 'Cusco', 'Peru', 'PE', -13.5357, -71.9388, 'SA'],
    ['BOG', 'El Dorado', 'Bogotá', 'Kolombiya', 'CO', 4.7016, -74.1469, 'SA'],
    ['UIO', 'Mariscal Sucre', 'Quito', 'Ekvador', 'EC', -0.1292, -78.3575, 'SA'],
    ['MVD', 'Carrasco', 'Montevideo', 'Uruguay', 'UY', -34.8384, -56.0308, 'SA'],
    ['CCS', 'Simón Bolívar', 'Karakas', 'Venezuela', 'VE', 10.6012, -66.9913, 'SA'],

    // --- Afrika (AF) — 17 meydan ---
    ['CAI', 'Kahire', 'Kahire', 'Mısır', 'EG', 30.1219, 31.4056, 'AF'],
    ['SSH', 'Şarm El-Şeyh', 'Şarm El-Şeyh', 'Mısır', 'EG', 27.9773, 34.3950, 'AF'],
    ['CMN', 'Mohammed V', 'Kazablanka', 'Fas', 'MA', 33.3675, -7.5899, 'AF'],
    ['RAK', 'Menara', 'Marakeş', 'Fas', 'MA', 31.6069, -8.0363, 'AF'],
    ['ALG', 'Houari Boumediene', 'Cezayir', 'Cezayir', 'DZ', 36.6910, 3.2154, 'AF'],
    ['TUN', 'Tunis-Carthage', 'Tunus', 'Tunus', 'TN', 36.8510, 10.2272, 'AF'],
    ['ADD', 'Bole', 'Addis Ababa', 'Etiyopya', 'ET', 8.9779, 38.7993, 'AF'],
    ['NBO', 'Jomo Kenyatta', 'Nairobi', 'Kenya', 'KE', -1.3192, 36.9278, 'AF'],
    ['DAR', 'Julius Nyerere', 'Darüsselam', 'Tanzanya', 'TZ', -6.8781, 39.2026, 'AF'],
    ['ZNZ', 'Abeid Amani Karume', 'Zanzibar', 'Tanzanya', 'TZ', -6.2220, 39.2249, 'AF'],
    ['LOS', 'Murtala Muhammed', 'Lagos', 'Nijerya', 'NG', 6.5774, 3.3212, 'AF'],
    ['ACC', 'Kotoka', 'Akra', 'Gana', 'GH', 5.6052, -0.1668, 'AF'],
    ['DSS', 'Blaise Diagne', 'Dakar', 'Senegal', 'SN', 14.6700, -17.0733, 'AF'],
    ['JNB', 'O.R. Tambo', 'Johannesburg', 'Güney Afrika', 'ZA', -26.1367, 28.2411, 'AF'],
    ['CPT', 'Cape Town', 'Cape Town', 'Güney Afrika', 'ZA', -33.9715, 18.6021, 'AF'],
    ['MRU', 'Sir Seewoosagur Ramgoolam', 'Port Louis', 'Mauritius', 'MU', -20.4302, 57.6836, 'AF'],
    ['SEZ', 'Seyşeller', 'Mahé', 'Seyşeller', 'SC', -4.6743, 55.5218, 'AF'],

    // --- Okyanusya (OC) — 10 meydan ---
    ['SYD', 'Kingsford Smith', 'Sidney', 'Avustralya', 'AU', -33.9399, 151.1753, 'OC'],
    ['MEL', 'Tullamarine', 'Melbourne', 'Avustralya', 'AU', -37.6690, 144.8410, 'OC'],
    ['BNE', 'Brisbane', 'Brisbane', 'Avustralya', 'AU', -27.3942, 153.1218, 'OC'],
    ['PER', 'Perth', 'Perth', 'Avustralya', 'AU', -31.9403, 115.9669, 'OC'],
    ['AKL', 'Auckland', 'Auckland', 'Yeni Zelanda', 'NZ', -37.0082, 174.7850, 'OC'],
    ['CHC', 'Christchurch', 'Christchurch', 'Yeni Zelanda', 'NZ', -43.4894, 172.5322, 'OC'],
    ['ZQN', 'Queenstown', 'Queenstown', 'Yeni Zelanda', 'NZ', -45.0211, 168.7392, 'OC'],
    ['NAN', 'Nadi', 'Nadi', 'Fiji', 'FJ', -17.7554, 177.4434, 'OC'],
    ['PPT', 'Faa\'a', 'Tahiti', 'Fransız Polinezyası', 'PF', -17.5537, -149.6063, 'OC'],
    ['GUM', 'Antonio B. Won Pat', 'Hagåtña', 'Guam', 'GU', 13.4835, 144.7960, 'OC']
  ];

  function normalizeText(value) {
    return String(value || '')
      .toLocaleLowerCase('tr')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ş/g, 's')
      .replace(/ı/g, 'i')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/ø/g, 'o')
      .replace(/ß/g, 'ss')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const toRad = Math.PI / 180;
    const dLat = (lat2 - lat1) * toRad;
    const dLng = (lng2 - lng1) * toRad;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  }

  function wrapLng(lng) {
    return ((((lng + 180) % 360) + 360) % 360) - 180;
  }

  function formatCoordLabel(lat, lng) {
    const latStr = Math.abs(lat).toFixed(2) + '°' + (lat >= 0 ? 'K' : 'G');
    const lngStr = Math.abs(lng).toFixed(2) + '°' + (lng >= 0 ? 'D' : 'B');
    return latStr + ' ' + lngStr;
  }

  const AIRPORTS = Object.freeze(
    RAW_AIRPORTS.map(function (entry) {
      const code = entry[0];
      const name = entry[1];
      const city = entry[2];
      const country = entry[3];
      const cc = entry[4];
      const lat = entry[5];
      const lng = entry[6];
      const region = entry[7];
      return Object.freeze({
        code: code,
        name: name,
        city: city,
        country: country,
        cc: cc,
        lat: lat,
        lng: lng,
        region: region,
        custom: false,
        _search: normalizeText([code, name, city, country, cc].join(' '))
      });
    })
  );

  const AIRPORT_BY_CODE = Object.create(null);
  for (let i = 0; i < AIRPORTS.length; i += 1) {
    AIRPORT_BY_CODE[AIRPORTS[i].code] = AIRPORTS[i];
  }
  Object.freeze(AIRPORT_BY_CODE);

  function getAirportByCode(code) {
    if (!code) return null;
    return AIRPORT_BY_CODE[String(code).toUpperCase()] || null;
  }

  function searchAirports(query, region) {
    const q = normalizeText(query);
    const filterRegion = region && region !== 'ALL' ? region : null;
    const results = [];

    for (let i = 0; i < AIRPORTS.length; i += 1) {
      const ap = AIRPORTS[i];
      if (filterRegion && ap.region !== filterRegion) continue;
      if (q && ap._search.indexOf(q) === -1) continue;
      results.push(ap);
    }

    if (q) {
      results.sort(function (a, b) {
        const aCode = normalizeText(a.code);
        const bCode = normalizeText(b.code);
        const aExact = aCode === q ? 0 : (aCode.indexOf(q) === 0 ? 1 : (normalizeText(a.city).indexOf(q) === 0 ? 2 : 3));
        const bExact = bCode === q ? 0 : (bCode.indexOf(q) === 0 ? 1 : (normalizeText(b.city).indexOf(q) === 0 ? 2 : 3));
        if (aExact !== bExact) return aExact - bExact;
        return a.city.localeCompare(b.city, 'tr');
      });
    }

    return results;
  }

  function findNearestAirport(lat, lng) {
    const cleanLng = wrapLng(Number(lng));
    const cleanLat = Math.max(-90, Math.min(90, Number(lat)));
    let best = AIRPORTS[0];
    let bestDist = Infinity;

    for (let i = 0; i < AIRPORTS.length; i += 1) {
      const ap = AIRPORTS[i];
      const d = haversineKm(cleanLat, cleanLng, ap.lat, ap.lng);
      if (d < bestDist) {
        bestDist = d;
        best = ap;
      }
    }

    return { airport: best, distanceKm: bestDist };
  }

  function createCustomWaypoint(lat, lng, options) {
    const opts = options || {};
    const safeLat = Math.max(-85, Math.min(85, Number(lat)));
    const safeLng = wrapLng(Number(lng));
    const nearest = findNearestAirport(safeLat, safeLng);
    const shortTag = opts.code || (opts.isGps ? 'GPS' : 'PIN');
    const cityLabel = opts.city || (nearest.distanceKm <= 65 ? nearest.airport.city + ' yakını' : formatCoordLabel(safeLat, safeLng));

    return Object.freeze({
      code: shortTag,
      name: opts.name || (opts.isGps ? 'Mevcut Konumum' : 'Harita Noktası'),
      city: cityLabel,
      country: opts.country || (nearest.distanceKm <= 120 ? nearest.airport.country : 'Özel Koordinat'),
      cc: opts.cc || (nearest.distanceKm <= 120 ? nearest.airport.cc : 'XX'),
      lat: Number(safeLat.toFixed(5)),
      lng: Number(safeLng.toFixed(5)),
      region: opts.region || nearest.airport.region,
      custom: true
    });
  }

  global.FF_REGIONS = REGIONS;
  global.FF_AIRPORTS = AIRPORTS;
  global.FF_AIRPORT_UTILS = Object.freeze({
    normalizeText: normalizeText,
    haversineKm: haversineKm,
    wrapLng: wrapLng,
    formatCoordLabel: formatCoordLabel,
    getByCode: getAirportByCode,
    search: searchAirports,
    findNearest: findNearestAirport,
    createWaypoint: createCustomWaypoint
  });
})(window);