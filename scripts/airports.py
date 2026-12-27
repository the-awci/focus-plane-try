"""OurAirports → küçük çevrimdışı yolcu meydanı tablosu. Python 3.10+."""
import argparse
import csv
import hashlib
import json
import re
import unicodedata
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

OUT = Path(__file__).resolve().parents[1] / 'data/airports.json'
# Eski paketten hiçbir satır taşınmaz. Tarihî ve üs kodlarını ayrıca reddet.
EXCLUDED = set("""
LTAG LTBG LTBL LTAD LTBI LTAE LTAH ETAR EGUN EGUL LIPA RODN KEDW KADW PGUA
LTBA LTAF EDDT EDDI VHHX LGAT KCGX LTBF LTBQ PWAK PATC PKWA ID-0340
IT-0313 IT-0675 IT-0437
""".split())
# DHMİ yolcu tablosu ∩ tarifeli ve açık sert pistli Türkiye kayıtları.
EXPECTED_TR = set("""
ESB AYT GZT KFS KYA MZH VAS ONQ MLX ASR TJK DNZ NAV CKZ ADB YEI DLM TEQ AOE KZR
EZS OGU DIY ERC ERZ KSY TZX VAN BAL MSR NOP KCM AJI ADF MQM GNY IGD BGG NKT YKO
HTY COV ISE EDO BJV GZP SZF SAW IST RZV
""".split())
DEFENCE = re.compile(
    r'\b(?:air\s*(?:force|base|station|national guard)|airforce|joint base|army|naval|navy|'
    r'military|militar[eiy]?|marine corps|fighter base|jet base|radar station|fliegerhorst|'
    r'base a[eé]r(?:ea|ienne)|base militar|hava us\w*|askeri|ana jet us\w*|'
    r'afb|aaf|nas|naf|mcas|mcaf|arb|angb|cgas|raf|rcaf|raaf|rnzaf|jasdf|jgsdf|jmsdf|'
    r'usaf|usn|usmc|closed|decommissioned|cargo only|private use only)\b')
HARD = set('ASP ASPH ASPHALT ASFALT CON CONC CONCRETE PEM BIT BITUM BITUMEN BITUMINOUS PAVED TARMAC'.split())
CITIES = dict(IST='İstanbul', SAW='İstanbul', ADB='İzmir', COV='Çukurova', YEI='Bursa',
              KZR='Kütahya', EDO='Balıkesir', HTY='Hatay', TEQ='Tekirdağ', ONQ='Zonguldak',
              OGU='Ordu-Giresun', RZV='Rize-Artvin', BJV='Bodrum', GZP='Gazipaşa')
ALIASES = {'COV':'Adana Mersin Tarsus', 'KZR':'Afyon Uşak Altıntaş', 'GZP':'Alanya',
           'EDO':'Edremit', 'DLM':'Muğla', 'BJV':'Muğla', 'ONQ':'Çaycuma',
           'LHR':'Londra', 'STN':'Londra', 'LGW':'Londra', 'LTN':'Londra', 'LCY':'Londra',
           'FCO':'Roma', 'CIA':'Roma', 'MXP':'Milano', 'LIN':'Milano', 'VCE':'Venedik',
           'BRU':'Brüksel', 'ATH':'Atina', 'BUD':'Budapeşte', 'PRG':'Prag', 'VIE':'Viyana',
           'MUC':'Münih', 'GVA':'Cenevre', 'SVO':'Moskova', 'DME':'Moskova', 'VKO':'Moskova',
           'HND':'Tokyo', 'NRT':'Tokyo', 'PEK':'Pekin', 'CAI':'Kahire', 'DXB':'Dubai'}

def paved(surface):
    # Birleşik yüzeylerde her parça açıkça sert olmalı. -G vb. durum ekidir.
    s = re.sub(r'[-/ ](?:G|F|P|E|GROOVED)$', '', surface.strip().upper())
    return all(part in HARD for part in re.split(r'[ /,+&-]+', s))

def reject(a):
    if a['scheduled_service'] != 'yes' or a['type'] not in {
            'large_airport', 'medium_airport', 'small_airport'}:
        return True
    if any(a[k] in EXCLUDED for k in ('ident', 'icao_code', 'gps_code')):
        return True
    text = ' '.join(a[k] for k in ('name','keywords','wikipedia_link','home_link'))
    text = unicodedata.normalize('NFKD', text.casefold().replace('ı','i'))
    text = ''.join(c for c in text if not unicodedata.combining(c)).replace('_',' ')
    return bool(DEFENCE.search(text) or '.mil/' in text)

def rows(path):
    with path.open(encoding='utf-8-sig', newline='') as src:
        yield from csv.DictReader(src)

def build(folder):
    fields = set()
    for r in rows(folder / 'runways.csv'):
        if r['closed'] == '0' and paved(r['surface']):
            fields.add((r['airport_ref'], r['airport_ident']))
    result = []
    seen = set()
    for a in rows(folder / 'airports.csv'):
        if (a['id'], a['ident']) not in fields or reject(a):
            continue
        code = a['iata_code'] or a['icao_code'] or a['ident']
        cc = a['iso_country']
        if code in seen:
            raise ValueError(f'Tekrarlanan kod {code}')
        seen.add(code)
        lat, lon = (round(float(a[k+'_deg']),5) for k in ('latitude','longitude'))
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            raise ValueError(code)
        city = CITIES.get(code) or a['municipality'] or a['name']
        name = a['name']
        if cc == 'TR':
            name = re.sub(r' (International )?Airport$', ' Havalimanı', name).replace('Istanbul', 'İstanbul')
        order = {'large_airport':0, 'medium_airport':1, 'small_airport':2}[a['type']]
        result.append([code, a['icao_code'] or a['ident'], city, name, cc, a['continent'],
                       lat, lon, order, ALIASES.get(code,'')])
    tr = {r[0] for r in result if r[4]=='TR'}
    if tr != EXPECTED_TR or not any(r[:2]==['ONQ','LTAS'] for r in result):
        raise ValueError(f'Türkiye listesini yeni DHMİ tablosuyla karşılaştırın. Fark: {tr ^ EXPECTED_TR}')
    if len(result)<2500:
        raise ValueError('Eksik veri. CSV dosyalarını denetleyin.')
    result.sort(key=lambda x: (x[8], x[4]!='TR', x[0]))
    OUT.write_text(json.dumps(result, ensure_ascii=False, separators=(',',':'))+'\n', encoding='utf-8')
    print(f'{len(result)} meydan, Türkiye {len(tr)}, ONQ/LTAS doğrulandı')

def main():
    p = argparse.ArgumentParser()
    p.add_argument('--csv-dir',type=Path,help='İki OurAirports CSV dosyasının klasörü')
    args = p.parse_args()
    with TemporaryDirectory() as tmp:
        folder = args.csv_dir or Path(tmp)
        for name in ('airports.csv','runways.csv'):
            path = folder / name
            if not args.csv_dir:
                with urlopen('https://ourairports.com/data/'+name, timeout=90) as res:
                    path.write_bytes(res.read())
            print(name,hashlib.sha256(path.read_bytes()).hexdigest())
        build(folder)

if __name__ == '__main__':
    main()
