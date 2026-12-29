"""型付き配列を並べた 1 つのファイル（.bin）と、その目次（.json）。読む側は src/cat/CatAssets.ts の Pack"""
import os, json
import numpy as np


class Pack:
    def __init__(s): s.toc, s.raw, s.at = {}, [], 0

    def add(s, name, a, n=1):
        a = np.ascontiguousarray(a)
        s.toc[name] = [a.dtype.str[1:], n, a.size // n, s.at]
        b = a.tobytes()
        b += b'\0' * (-len(b) % 8)
        s.raw.append(b); s.at += len(b)

    def save(s, path, **meta):
        open(path + '.bin', 'wb').write(b''.join(s.raw))
        json.dump(dict(meta, arrays=s.toc), open(path + '.json', 'w'), ensure_ascii=False, separators=(',', ':'))
        print(f'{os.path.basename(path)}.bin {s.at/1e6:.2f} MB')


def unpack(path):
    """save の逆。名前 → 配列"""
    meta, raw = json.load(open(path + '.json')), open(path + '.bin', 'rb').read()
    return meta, {k: np.frombuffer(raw, '<' + t, n * c, at).reshape(c, n) for k, (t, n, c, at) in meta['arrays'].items()}
