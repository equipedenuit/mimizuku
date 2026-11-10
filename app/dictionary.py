"""Yomitan-format dictionaries: import into SQLite and look words up the way Yomitan does.

Lookup from a tapped position: every prefix of the following text (longest first) is matched
against headwords and readings, plus the dictionary forms Sudachi gives for the first word(s),
which handles conjugations (見放してない -> 見放す).
"""
import json
import re
import sqlite3
import threading
import zipfile
from pathlib import Path

from .db import DICT_DB_PATH, DICT_ZIP_DIR

SCHEMA = """
CREATE TABLE IF NOT EXISTS dictionaries (
    id INTEGER PRIMARY KEY,
    title TEXT UNIQUE NOT NULL,
    revision TEXT, zip_name TEXT NOT NULL,
    styles TEXT NOT NULL DEFAULT '',
    priority INTEGER NOT NULL DEFAULT 0,  -- lower is shown first
    enabled INTEGER NOT NULL DEFAULT 1,
    entries INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS terms (
    dict_id INTEGER NOT NULL,
    expression TEXT NOT NULL, reading TEXT NOT NULL,
    def_tags TEXT, rules TEXT, score INTEGER, glossary TEXT NOT NULL,
    sequence INTEGER, term_tags TEXT
);
"""
INDEXES = """
CREATE INDEX IF NOT EXISTS terms_expression ON terms(expression);
CREATE INDEX IF NOT EXISTS terms_reading ON terms(reading);
"""

# Display order: monolingual first, like the user's Hachidori popup shows them.
DEFAULT_PRIORITY = {
    "小学館例解学習国語 第十二版": 0,
    "明鏡国語辞典 第三版": 1,
    "Jitendex.org": 2,
    "daijirin4-gpt-6-luna en-jp": 3,
}

KANA_ONLY = re.compile(r"^[぀-ヿー]+$")
MAX_SCAN = 16

_local = threading.local()


def _conn():
    conn = getattr(_local, "conn", None)
    if conn is None:
        conn = sqlite3.connect(f"file:{DICT_DB_PATH}?mode=ro", uri=True, check_same_thread=False, timeout=60)
        conn.row_factory = sqlite3.Row
        _local.conn = conn
    return conn


def _write_conn():
    conn = sqlite3.connect(DICT_DB_PATH, timeout=60)
    conn.executescript(SCHEMA)
    return conn


def _insert_zip(conn, zpath):
    with zipfile.ZipFile(zpath) as z:
        index = json.loads(z.read("index.json"))
        title = index["title"]
        if conn.execute("SELECT 1 FROM dictionaries WHERE title=?", (title,)).fetchone():
            raise ValueError(f"“{title}” is already installed.")
        styles = z.read("styles.css").decode("utf-8", "replace") if "styles.css" in z.namelist() else ""
        prio = next((p for k, p in DEFAULT_PRIORITY.items() if title.startswith(k)), None)
        if prio is None:  # new dictionaries go last
            prio = (conn.execute("SELECT MAX(priority) FROM dictionaries").fetchone()[0] or 0) + 1
        cur = conn.execute(
            "INSERT INTO dictionaries(title, revision, zip_name, styles, priority) VALUES (?,?,?,?,?)",
            (title, str(index.get("revision", "")), zpath.name, styles, prio))
        dict_id = cur.lastrowid
        count = 0
        for name in sorted(n for n in z.namelist() if re.match(r"term_bank_\d+\.json$", n)):
            rows = []
            for e in json.loads(z.read(name)):
                rows.append((dict_id, e[0], e[1] or e[0], e[2], e[3], e[4],
                             json.dumps(e[5], ensure_ascii=False), e[6] if len(e) > 6 else None,
                             e[7] if len(e) > 7 else None))
            conn.executemany("INSERT INTO terms VALUES (?,?,?,?,?,?,?,?,?)", rows)
            count += len(rows)
        conn.execute("UPDATE dictionaries SET entries=? WHERE id=?", (count, dict_id))
        if not count:
            raise ValueError("This file has no vocabulary entries. It may be a kanji or frequency dictionary.")
    return title, count


def import_one(zpath):
    """Add one Yomitan zip to the existing database (used by uploads from the app)."""
    conn = _write_conn()
    try:
        with conn:
            title, count = _insert_zip(conn, Path(zpath))
        conn.executescript(INDEXES)
    finally:
        conn.close()
    return title, count


def import_all(log=print):
    """(Re)build dictionaries.db from every zip in data/dict-zips."""
    DICT_DB_PATH.unlink(missing_ok=True)
    conn = _write_conn()
    for zpath in sorted(DICT_ZIP_DIR.glob("*.zip")):
        title, count = _insert_zip(conn, zpath)
        log(f"{title}: {count} entries")
    conn.executescript(INDEXES)
    conn.commit()
    conn.close()
    _local.__dict__.clear()


def delete(dict_id):
    conn = _write_conn()
    with conn:
        row = conn.execute("SELECT zip_name FROM dictionaries WHERE id=?", (dict_id,)).fetchone()
        conn.execute("DELETE FROM terms WHERE dict_id=?", (dict_id,))
        conn.execute("DELETE FROM dictionaries WHERE id=?", (dict_id,))
    conn.close()
    if row:
        (DICT_ZIP_DIR / row[0]).unlink(missing_ok=True)


_sudachi = None
_sudachi_lock = threading.Lock()


def _tokenizer():
    """Caller must hold _sudachi_lock (Sudachi tokenizers are not thread-safe)."""
    global _sudachi
    if _sudachi is None:
        from sudachipy import Dictionary
        _sudachi = Dictionary(dict="core").create()
    return _sudachi


def _lemma_candidates(text):
    """Dictionary forms of the word starting the text, with the length of text they cover."""
    from sudachipy import SplitMode
    out = []
    with _sudachi_lock:
        tok = _tokenizer()
        for mode in (SplitMode.C, SplitMode.A):
            ms = tok.tokenize(text[:MAX_SCAN * 2], mode)
            if not len(ms):
                continue
            m = ms[0]
            surface = m.surface()
            for form in (m.dictionary_form(), m.normalized_form()):
                if form and form != surface:
                    out.append((form, len(surface)))
    return out


def dictionaries(include_disabled=False):
    rows = _conn().execute(
        "SELECT d.id, d.title, d.revision, d.styles, d.priority, d.enabled, d.entries FROM dictionaries d "
        + ("" if include_disabled else "WHERE d.enabled ") + "ORDER BY d.priority, d.id")
    return [dict(r) for r in rows]


def lookup(text, limit_per_dict=6):
    """Entries for the word at the start of `text`, Yomitan-style. Returns (matched_length, entries)."""
    text = text.strip()[:MAX_SCAN * 2]
    if not text:
        return 0, []
    conn = _conn()
    candidates = []  # (query, source_length, via_reading)
    for n in range(min(len(text), MAX_SCAN), 0, -1):
        candidates.append((text[:n], n))
    candidates += _lemma_candidates(text)

    # Same query from several sources (prefix, Sudachi forms): keep its longest source.
    best_for = {}
    for query, length in candidates:
        best_for[query] = max(best_for.get(query, 0), length)
    candidates = sorted(best_for.items(), key=lambda c: -c[1])

    found = {}
    seen_rows = set()
    best_len = 0
    for query, length in candidates:
        if length < best_len:
            continue
        cols = ["expression"] + (["reading"] if KANA_ONLY.match(query) else [])
        for col in cols:
            for r in conn.execute(
                    f"SELECT t.rowid AS rid, t.*, d.title, d.priority FROM terms t JOIN dictionaries d ON d.id = t.dict_id "
                    f"WHERE d.enabled AND t.{col} = ? ORDER BY d.priority, t.score DESC LIMIT 60", (query,)):
                if r["rid"] in seen_rows:
                    continue
                seen_rows.add(r["rid"])
                if length > best_len:
                    found.clear()
                    best_len = length
                key = (r["expression"], r["reading"])
                group = found.setdefault(key, {"expression": r["expression"], "reading": r["reading"],
                                               "source": text[:length], "via_reading": col == "reading",
                                               "definitions": []})
                if sum(1 for d in group["definitions"] if d["dict_id"] == r["dict_id"]) >= limit_per_dict:
                    continue
                group["definitions"].append({
                    "dict_id": r["dict_id"], "dictionary": r["title"], "priority": r["priority"],
                    "def_tags": r["def_tags"], "term_tags": r["term_tags"], "score": r["score"],
                    "glossary": json.loads(r["glossary"]),
                })
    entries = list(found.values())
    for e in entries:
        e["definitions"].sort(key=lambda d: (d["priority"], -(d["score"] or 0)))
    # Headword matches before reading-only matches, then the best dictionary/score.
    entries.sort(key=lambda e: (e["via_reading"], e["expression"] != e["source"],
                                min(d["priority"] for d in e["definitions"]),
                                -max(d["score"] or 0 for d in e["definitions"])))
    return best_len, entries[:12]


def dictionary_file(dict_id, path):
    """Bytes of an image referenced by a dictionary's structured content."""
    row = _conn().execute("SELECT zip_name FROM dictionaries WHERE id = ?", (dict_id,)).fetchone()
    if not row or ".." in Path(path).parts:
        return None
    try:
        with zipfile.ZipFile(DICT_ZIP_DIR / row["zip_name"]) as z:
            return z.read(path)
    except KeyError:
        return None


if __name__ == "__main__":
    import sys
    if sys.argv[1:] == ["import"]:
        import_all()
    else:
        n, entries = lookup(sys.argv[1])
        print("longueur reconnue:", n)
        for e in entries:
            print(f"- {e['expression']}【{e['reading']}】 (source {e['source']}):",
                  ", ".join(sorted({d['dictionary'] for d in e['definitions']})))
