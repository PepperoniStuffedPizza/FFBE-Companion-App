"""List (and optionally fetch members of) remote zip files with HTTP range requests, without downloading them.
Used for Exvius Offline's data packs (GitHub release assets of 1+ GB): its decoded unit table F_UNIT_MST.ndjson is
5 MB inside one of them (see README, save import). Reads only the zip index, then the one member.
usage: python tools/remote-zip.py list <latest.json> <out.json>
       python tools/remote-zip.py get <zip url> <member name> <out file>
       python tools/remote-zip.py getmany <index.json from list> <names.txt, one member per line> <out dir>
         (each member goes into <out dir> under its base name; ones already there are skipped)"""
import json, os, struct, sys, urllib.request, zlib

def rng(url, start, end):
    req = urllib.request.Request(url, headers={'Range': f'bytes={start}-{end}', 'User-Agent': 'zip-index-reader'})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()

def size_of(url):
    req = urllib.request.Request(url, headers={'Range': 'bytes=0-0', 'User-Agent': 'zip-index-reader'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return int(r.headers['Content-Range'].split('/')[-1])

def central(url, size):
    tail = rng(url, max(0, size - 70000), size - 1)
    i = tail.rfind(b'PK\x05\x06')
    cd_size, cd_off = struct.unpack('<II', tail[i + 12:i + 20])
    if cd_off == 0xFFFFFFFF or cd_size == 0xFFFFFFFF:
        j = tail.rfind(b'PK\x06\x07')
        z64 = struct.unpack('<Q', tail[j + 8:j + 16])[0]
        rec = rng(url, z64, z64 + 56)
        cd_size, cd_off = struct.unpack('<QQ', rec[40:56])
    cd = rng(url, cd_off, cd_off + cd_size - 1)
    out, p = [], 0
    while p + 46 <= len(cd) and cd[p:p + 4] == b'PK\x01\x02':
        method, = struct.unpack('<H', cd[p + 10:p + 12])
        csize, usize = struct.unpack('<II', cd[p + 20:p + 28])
        nl, el, cl = struct.unpack('<HHH', cd[p + 28:p + 34])
        off, = struct.unpack('<I', cd[p + 42:p + 46])
        name = cd[p + 46:p + 46 + nl].decode('utf-8', 'replace')
        extra = cd[p + 46 + nl:p + 46 + nl + el]
        q = 0
        while q + 4 <= len(extra):
            hid, hl = struct.unpack('<HH', extra[q:q + 4])
            if hid == 1:
                vals, k = [], q + 4
                for want in (usize == 0xFFFFFFFF, csize == 0xFFFFFFFF, off == 0xFFFFFFFF):
                    if want: vals.append(struct.unpack('<Q', extra[k:k + 8])[0]); k += 8
                it = iter(vals)
                if usize == 0xFFFFFFFF: usize = next(it)
                if csize == 0xFFFFFFFF: csize = next(it)
                if off == 0xFFFFFFFF: off = next(it)
            q += 4 + hl
        out.append({'name': name, 'method': method, 'csize': csize, 'usize': usize, 'off': off})
        p += 46 + nl + el + cl
    return out

if sys.argv[1] == 'list':
    latest = json.load(open(sys.argv[2], encoding='utf-8'))
    res = {}
    for pk in latest['packs']:
        try:
            ents = central(pk['url'], pk['size'])
            res[pk['id']] = {'url': pk['url'], 'entries': ents}
            print(pk['id'], len(ents), 'entries', flush=True)
        except Exception as e:
            print(pk['id'], 'ERROR', e, flush=True)
    json.dump(res, open(sys.argv[3], 'w', encoding='utf-8'))
elif sys.argv[1] == 'getmany':
    # fetch many members at once, using the index 'list' wrote (no need to re-read each zip's central directory)
    idx = json.load(open(sys.argv[2], encoding='utf-8'))
    want = set(l.strip() for l in open(sys.argv[3], encoding='utf-8') if l.strip())
    os.makedirs(sys.argv[4], exist_ok=True)
    n = 0
    for pk in idx.values():
        for e in pk['entries']:
            dst = os.path.join(sys.argv[4], os.path.basename(e['name']))
            if e['name'] in want and not os.path.exists(dst):
                head = rng(pk['url'], e['off'], e['off'] + 29)
                nl, el = struct.unpack('<HH', head[26:30])
                start = e['off'] + 30 + nl + el
                data = rng(pk['url'], start, start + e['csize'] - 1)
                open(dst, 'wb').write(zlib.decompress(data, -15) if e['method'] == 8 else data)
                n += 1
    print('fetched', n)
elif sys.argv[1] == 'get':
    url, member, dst = sys.argv[2:5]
    e = next(x for x in central(url, size_of(url)) if x['name'] == member)
    head = rng(url, e['off'], e['off'] + 29)
    nl, el = struct.unpack('<HH', head[26:30])
    start = e['off'] + 30 + nl + el
    data = rng(url, start, start + e['csize'] - 1)
    data = zlib.decompress(data, -15) if e['method'] == 8 else data
    open(dst, 'wb').write(data)
    print('wrote', dst, len(data))
