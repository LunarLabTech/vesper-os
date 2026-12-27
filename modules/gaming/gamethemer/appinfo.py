"""Minimal reader for Steam's appcache/appinfo.vdf (v27-v29): appid -> {name, type}."""
import struct, os

def _kv(buf, i, strings):
    out = {}
    while True:
        t = buf[i]; i += 1
        if t == 8: return out, i
        if strings is not None:
            k = strings[struct.unpack_from('<i', buf, i)[0]]; i += 4
        else:
            e = buf.index(b'\0', i); k = buf[i:e].decode('utf8', 'replace'); i = e + 1
        if t == 0: v, i = _kv(buf, i, strings)
        elif t == 1: e = buf.index(b'\0', i); v = buf[i:e].decode('utf8', 'replace'); i = e + 1
        elif t in (2, 3, 4, 6): v = struct.unpack_from('<i', buf, i)[0]; i += 4
        elif t in (7, 10): v = struct.unpack_from('<Q', buf, i)[0]; i += 8
        else: raise ValueError(f'type {t}')
        out[k] = v

def read(path):
    buf = open(path, 'rb').read()
    magic, _ = struct.unpack_from('<II', buf, 0); ver = magic & 0xff
    i = 8; strings = None
    if ver >= 0x29:
        off = struct.unpack_from('<q', buf, 8)[0]; i = 16
        n = struct.unpack_from('<I', buf, off)[0]; strings = []; j = off + 4
        for _ in range(n):
            e = buf.index(b'\0', j); strings.append(buf[j:e].decode('utf8', 'replace')); j = e + 1
    apps = {}
    while i < len(buf) - 4:
        aid, size = struct.unpack_from('<II', buf, i)
        if aid == 0: break
        start = i + 8; body = start + (40 + 20 if ver >= 0x28 else 40)
        try:
            kv, _ = _kv(buf, body, strings)
            c = kv.get('appinfo', kv).get('common', {})
            apps[str(aid)] = {'name': c.get('name'), 'type': (c.get('type') or '').lower()}
        except Exception:
            pass
        i = start + size
    return apps

if __name__ == '__main__':
    import sys
    a = read(os.path.expanduser('~/.steam/steam/appcache/appinfo.vdf'))
    print(len(a)); [print(k, a[k]) for k in sys.argv[1:]]
