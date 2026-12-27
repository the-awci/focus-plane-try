"""Natural Earth harita geometrisini ve adlarını çevrimdışı kullanım için hazırlar."""
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

import shapefile

OUT = Path(__file__).resolve().parents[1] / 'data'
# Zoom 18'de bir ekran pikseli dört koordinat birimine eşittir.
UNITS = 1 << 28


def source(folder, scale, dataset, group='cultural'):
    name = f'ne_{scale}_{dataset}'
    url = f'https://naturalearth.s3.amazonaws.com/{scale}_{group}/{name}.zip'
    target = Path(folder) / (name + '.zip')
    if not target.exists():
        with urlopen(url, timeout=90) as res:
            target.write_bytes(res.read())
    return shapefile.Reader(str(target))


def label(a):
    return a.NAME_TR if a.NAME_TR and a.NAME_TR != '-99' else a.NAME


def names(folder):
    places = []
    with source(folder, '50m', 'admin_0_countries') as countries:
        for a in countries.records():
            places.append([label(a), round(a.LABEL_Y, 4), round(a.LABEL_X, 4),
                           max(2, int(a.MIN_ZOOM) + 1), 1])
    with source(folder, '10m', 'populated_places') as cities:
        for a in sorted(cities.records(), key=lambda a: (-a.ADM0CAP, -a.POP_MAX)):
            if abs(a.LATITUDE) <= 85:
                places.append([label(a), round(a.LATITUDE, 5), round(a.LONGITUDE, 5),
                               max(3 if a.ADM0CAP else 4, round(a.MIN_ZOOM)), 0])
    return places


def project(lon, lat):
    lat = min(85.05112878, max(-85.05112878, lat))
    y = math.asinh(math.tan(math.radians(lat))) / math.pi
    return (round((lon + 180) / 360 * UNITS), round((1 - y) * UNITS / 2))


def encode_delta(n):
    """İşaret bitini en alta taşı, her karakterde 5 veri biti ile bir devam biti tut."""
    value = 2 * n if n >= 0 else -2 * n - 1
    result = ''
    while value >= 32:
        result += chr(63 + 32 + (value & 31))
        value >>= 5
    return result + chr(63 + value)


def geometry(folder, dataset, polygon=True):
    """Her parçanın ilk noktası mutlak, kalan noktalar bir önceki noktaya göre."""
    group = 'physical' if polygon else 'cultural'
    paths = []
    with source(folder, '10m', dataset, group) as data:
        for feature in data.iterShapeRecords():
            # Natural Earth, sıfır koordinatını sınamak için yapay bir kare de içerir.
            if str(feature.record[0]).lower() == 'null island':
                continue
            shape = feature.shape
            cuts = [*shape.parts, len(shape.points)]
            for i, j in zip(cuts, cuts[1:]):
                points = []
                for lon, lat in shape.points[i:j]:
                    p = project(lon, lat)
                    if not points or points[-1] != p:
                        points.append(p)
                if polygon and points and points[0] == points[-1]:
                    points.pop()
                if len(points) < (3 if polygon else 2):
                    continue
                encoded = []
                x, y = 0, 0
                for px, py in points:
                    encoded.extend((encode_delta(px - x), encode_delta(py - y)))
                    x, y = px, py
                paths.append([len(points), ''.join(encoded)])
    return paths


def save(file, payload):
    (OUT / file).write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':'))
                            + '\n', encoding='utf-8')


def build(folder):
    places = names(folder)
    land = geometry(folder, 'land')
    lakes = geometry(folder, 'lakes')
    borders = geometry(folder, 'admin_0_boundary_lines_land', polygon=False)
    save('labels.json', dict(places=places))
    save('geography.json', dict(units=UNITS, land=land, lakes=lakes, borders=borders))
    print(f'{len(places)} etiket, {len(land)} kara ve {len(lakes)} göl halkası, '
          f'{len(borders)} sınır parçası')


if __name__ == '__main__':
    with TemporaryDirectory() as folder:
        build(folder)
