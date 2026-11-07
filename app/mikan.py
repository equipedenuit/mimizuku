"""Import immersion time from Mikan (見間), the YouTube immersion tracker browser extension.

Mikan keeps everything in the browser's extension storage, a LevelDB database, under one key:
watchData = {"YYYY-MM-DD": {"totalSeconds": …, "videos": {video_id: seconds}}}. This module reads
the latest value of that key straight from the database files (read-only, on copies), so the time
watched on YouTube in the browser adds to Mimizuku's own listening time in Stats.
"""
import glob
import json
import os
import shutil
import struct
import tempfile

MIKAN_IDS = ("kmjcmgkhjajkhgphmjgocgfdgnooojfc",)  # Chrome Web Store ID of "Mikan 見間"
BROWSER_DIRS = ("~/.config/chromium", "~/.config/google-chrome", "~/.config/BraveSoftware/Brave-Browser")
KEY = b"watchData"


def find_storage():
    """Folders holding Mikan's storage, in any profile of a Chromium-based browser."""
    found = []
    for base in BROWSER_DIRS:
        for ext_id in MIKAN_IDS:
            found += glob.glob(os.path.join(os.path.expanduser(base), "*", "Local Extension Settings", ext_id))
    return [d for d in found if os.path.isdir(d)]


# ---------- minimal LevelDB reader (log files and table files) ----------

def _varint(buf, pos):
    result = shift = 0
    while True:
        b = buf[pos]
        pos += 1
        result |= (b & 0x7F) << shift
        if not b & 0x80:
            return result, pos
        shift += 7


def _log_records(data):
    """Physical records of a LevelDB log file, reassembled into logical records."""
    out, pending, pos = [], b"", 0
    while pos + 7 <= len(data):
        block_left = 32768 - pos % 32768
        if block_left < 7:  # trailer padding at the end of a block
            pos += block_left
            continue
        length, rtype = struct.unpack_from("<HB", data, pos + 4)
        chunk = data[pos + 7:pos + 7 + length]
        pos += 7 + length
        if rtype == 1:
            out.append(chunk)
        elif rtype == 2:
            pending = chunk
        elif rtype == 3:
            pending += chunk
        elif rtype == 4:
            out.append(pending + chunk)
            pending = b""
        else:  # zero padding
            pos += block_left - 7 - length if length == 0 else 0
    return out


def _from_log(path):
    """(sequence, value) of every write of KEY in a log file."""
    found = []
    for rec in _log_records(open(path, "rb").read()):
        if len(rec) < 12:
            continue
        seq, count = struct.unpack_from("<QI", rec, 0)
        pos = 12
        try:
            for i in range(count):
                kind = rec[pos]
                pos += 1
                klen, pos = _varint(rec, pos)
                key = rec[pos:pos + klen]
                pos += klen
                value = None
                if kind == 1:
                    vlen, pos = _varint(rec, pos)
                    value = rec[pos:pos + vlen]
                    pos += vlen
                if key == KEY:
                    found.append((seq + i, value))
        except IndexError:
            continue
    return found


def _block(data, offset, size):
    raw, ctype = data[offset:offset + size], data[offset + size]
    if ctype == 1:  # snappy
        import cramjam
        raw = bytes(cramjam.snappy.decompress_raw(raw))
    return raw


def _block_entries(block):
    restarts = struct.unpack_from("<I", block, len(block) - 4)[0]
    end, pos, key = len(block) - 4 - 4 * restarts, 0, b""
    while pos < end:
        shared, pos = _varint(block, pos)
        unshared, pos = _varint(block, pos)
        vlen, pos = _varint(block, pos)
        key = key[:shared] + block[pos:pos + unshared]
        pos += unshared
        yield key, block[pos:pos + vlen]
        pos += vlen


def _from_table(path):
    data = open(path, "rb").read()
    if len(data) < 48:
        return []
    footer = data[-48:]
    _, p = _varint(footer, 0)
    _, p = _varint(footer, p)  # skip the metaindex handle
    index_off, p = _varint(footer, p)
    index_size, p = _varint(footer, p)
    found = []
    for _, handle in _block_entries(_block(data, index_off, index_size)):
        off, q = _varint(handle, 0)
        size, _ = _varint(handle, q)
        for ikey, value in _block_entries(_block(data, off, size)):
            if ikey[:-8] == KEY:
                tag = struct.unpack("<Q", ikey[-8:])[0]
                found.append((tag >> 8, value if tag & 0xFF == 1 else None))
    return found


def read_watch_data(folder):
    """Latest watchData of one Mikan storage folder, or {}."""
    with tempfile.TemporaryDirectory() as tmp:  # copies: the browser may be writing
        found = []
        for f in os.listdir(folder):
            src = os.path.join(folder, f)
            if f.endswith(".log") or f.endswith(".ldb"):
                dst = os.path.join(tmp, f)
                shutil.copyfile(src, dst)
                try:
                    found += _from_log(dst) if f.endswith(".log") else _from_table(dst)
                except Exception:
                    continue  # a damaged or half-written file: use the others
    if not found:
        return {}
    _, value = max(found, key=lambda x: x[0])
    try:
        return json.loads(value.decode("utf-8")) if value else {}
    except ValueError:
        return {}


def daily_seconds():
    """{day: seconds} watched on YouTube according to Mikan (all browser profiles merged)."""
    days = {}
    for folder in find_storage():
        for day, entry in read_watch_data(folder).items():
            days[day] = days.get(day, 0) + float((entry or {}).get("totalSeconds") or 0)
    return days
