"""Anki notes through AnkiConnect. The note type and fields are set in Settings (Lapis by default).
Cards wait in a queue while Anki is closed."""
import base64
import hashlib
import json
import logging
import re
import subprocess
import threading
import time
import urllib.parse
import urllib.request

from . import db
from .db import AUDIO_DIR, FAVORITE_DIR, connect

LOCAL_AUDIO = "http://127.0.0.1:5050/"  # "Local Audio Server for Yomichan" add-on
RETRY_S = 60
SYNC_AFTER_S = 20    # sync once no card has been added for this long

# Markers usable in field templates.
MARKERS = {
    "expression": "The word, in its dictionary form",
    "reading": "Its reading in kana",
    "furigana": "The word with its reading, as 漢字[かな]",
    "sentence": "The sentence, with the word in bold",
    "sentence-audio": "Audio clip of the sentence",
    "word-audio": "Pronunciation of the word (Local Audio Server add-on)",
    "glossary": "Definitions from your enabled dictionaries",
    "picture": "Picture of the scene (videos only)",
    "source": "Podcast or video, episode and time",
}
MARKER_RE = re.compile(r"\{(" + "|".join(re.escape(m) for m in MARKERS) + r")\}")

log = logging.getLogger("anki")


class AnkiUnavailable(Exception):
    pass


def invoke(action, url=None, key=None, **params):
    s = db.get_settings()
    url = url or s["anki_url"]
    key = s["anki_key"] if key is None else key
    if not url.startswith(("http://", "https://")):
        raise AnkiUnavailable(f"Invalid AnkiConnect address: {url}")
    payload = {"action": action, "version": 6, "params": params}
    if key:
        payload["key"] = key
    body = json.dumps(payload).encode()
    try:
        with urllib.request.urlopen(url, body, timeout=15) as r:
            resp = json.loads(r.read())
    except OSError as e:
        raise AnkiUnavailable(str(e)) from e
    if resp.get("error"):
        raise RuntimeError(resp["error"])
    return resp["result"]


def _clip(episode_id, start, end):
    """MP3 of [start, end] of the episode, with a little padding."""
    src = next(AUDIO_DIR.glob(f"{episode_id}.*"), None)
    if src is None:
        raise FileNotFoundError("The audio of this episode is not on this computer.")
    start = max(0.0, start - 0.25)
    out = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-ss", f"{start:.3f}", "-to", f"{end + 0.35:.3f}", "-i", str(src),
         "-vn", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "96k", "-f", "mp3", "-"],
        capture_output=True, check=True, timeout=60)
    return out.stdout


def _frame(episode_id, t):
    """JPEG of the video at time t, or None for audio-only episodes."""
    src = next(AUDIO_DIR.glob(f"{episode_id}.mp4"), None)
    if src is None:
        return None
    out = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-ss", f"{t:.3f}", "-i", str(src), "-frames:v", "1",
         "-vf", "scale=-2:'min(480,ih)'", "-q:v", "4", "-f", "image2", "-c:v", "mjpeg", "-"],
        capture_output=True, timeout=60)
    return out.stdout or None


def _picture(card):
    if fav := card.get("favorite_id"):
        path = FAVORITE_DIR / f"{fav}.jpg"
        return path.read_bytes() if path.exists() else None
    return _frame(card["episode_id"], (card["start"] + card["end"]) / 2)


def _word_audio(expression, reading):
    q = urllib.parse.urlencode({"term": expression, "reading": reading})
    try:
        with urllib.request.urlopen(f"{LOCAL_AUDIO}?{q}", timeout=5) as r:
            sources = json.loads(r.read()).get("audioSources") or []
        if not sources:
            return None
        with urllib.request.urlopen(sources[0]["url"], timeout=10) as r:
            data = r.read()
        # Sources are often Opus: convert to real MP3 so every Anki client (AnkiMobile too) plays it.
        out = subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-i", "pipe:0", "-vn", "-ac", "1",
             "-c:a", "libmp3lame", "-b:a", "96k", "-f", "mp3", "-"],
            input=data, capture_output=True, check=True, timeout=30)
        return out.stdout or None
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        return None


def _furigana(expression, reading):
    # Lapis renders "漢字[かな]" as ruby; kana-only words need no reading.
    return expression if not reading or reading == expression else f"{expression}[{reading}]"


def _store(name, data):
    return invoke("storeMediaFile", filename=name, data=base64.b64encode(data).decode())


def card_format(source):
    """Deck, note type, fields and options for a new card from "podcast" or "youtube"."""
    s = db.get_settings()
    fmt = json.loads(s["anki_formats"]).get(source) or db.DEFAULT_ANKI_FORMATS[source]
    return {**fmt, "tags": s["anki_tags"].split(), "allow_duplicates": s["anki_allow_duplicates"] == "1"}


def send(card):
    """Create the note now. Raises AnkiUnavailable if Anki is not running."""
    invoke("version")
    fmt = card.get("format") or card_format("podcast")
    deck = fmt["deck"]
    if deck not in invoke("deckNames"):
        invoke("createDeck", deck=deck)
    key = hashlib.sha1(f"{card['episode_id']}{card['start']}{card['expression']}".encode()).hexdigest()[:12]
    used = {m for template in fmt["fields"].values() for m in MARKER_RE.findall(template)}

    values = {
        "expression": card["expression"],
        "reading": card["reading"],
        "furigana": _furigana(card["expression"], card["reading"]),
        "sentence": card["sentence_html"],
        "glossary": card["glossary_html"],
        "source": card.get("source", ""),
        "sentence-audio": "", "word-audio": "", "picture": "",
    }
    # Media is only made and uploaded when a field uses it.
    if "sentence-audio" in used:
        name = f"podcast_{key}.mp3"
        fav = card.get("favorite_id")  # a favorite line keeps its own clip, even once the episode is deleted
        _store(name, (FAVORITE_DIR / f"{fav}.mp3").read_bytes() if fav else _clip(card["episode_id"], card["start"], card["end"]))
        values["sentence-audio"] = f"[sound:{name}]"
    if "word-audio" in used and (data := _word_audio(card["expression"], card["reading"])) is not None:
        name = f"podcast_word_{key}.mp3"
        _store(name, data)
        values["word-audio"] = f"[sound:{name}]"
    if "picture" in used and (frame := _picture(card)) is not None:
        name = f"podcast_{key}.jpg"
        _store(name, frame)
        values["picture"] = f'<img src="{name}">'

    fields = {field: MARKER_RE.sub(lambda m: values[m.group(1)], template)
              for field, template in fmt["fields"].items()}
    note_id = invoke("addNote", note={
        "deckName": deck, "modelName": fmt["model"], "fields": fields, "tags": fmt["tags"],
        "options": {"allowDuplicate": fmt.get("allow_duplicates", False), "duplicateScope": "deck"},
    })
    forget_known(card["expression"])
    return note_id


def guess_fields(model, field_names):
    """Starting templates for a note type, guessed from its field names."""
    if model == "Lapis":
        return {f: db.DEFAULT_ANKI_FIELDS.get(f, "") for f in field_names}
    def guess(name):
        n = name.lower()
        has = lambda *words: any(w in n for w in words)
        if has("pitch", "freq", "translation", "eng", "hint", "focus", "production", "selection"):
            return ""
        if has("sentence", "context") or n.startswith("sent"):
            if has("audio", "sound"): return "{sentence-audio}"
            if has("furigana", "reading", "kana"): return ""
            return "{sentence}"
        if has("audio", "sound"): return "{word-audio}"
        if has("picture", "image", "screenshot", "photo"): return "{picture}"
        if has("furigana"): return "{furigana}"
        if has("reading", "kana"): return "{reading}"
        if has("glossary", "definition", "def", "meaning", "back", "verso"): return "{glossary}"
        if has("source", "misc", "notes"): return "{source}"
        if has("expression", "word", "vocab", "term", "front", "recto", "target", "kanji"): return "{expression}"
        return ""
    return {f: guess(f) for f in field_names}


def enqueue(card):
    """Try to add now; keep it queued if Anki is closed. Returns (status, detail)."""
    with connect() as conn:
        qid = conn.execute("INSERT INTO anki_queue(created_at, payload) VALUES (?,?)",
                           (time.time(), json.dumps(card, ensure_ascii=False))).lastrowid
    return _process(qid, card)


_sync_timer = None
_sync_lock = threading.Lock()


def _schedule_sync():
    """Sync with AnkiWeb a little after the last new card, so the phone gets them on its next sync."""
    global _sync_timer
    if db.get_settings()["anki_auto_sync"] != "1":
        return
    with _sync_lock:
        if _sync_timer:
            _sync_timer.cancel()
        _sync_timer = threading.Timer(SYNC_AFTER_S, _sync)
        _sync_timer.daemon = True
        _sync_timer.start()


def _sync():
    try:
        invoke("sync")
        log.info("synced with AnkiWeb")
    except Exception as e:  # Anki closed again, or not signed in to AnkiWeb: Anki syncs on its own later
        log.warning("AnkiWeb sync failed: %s", e)


def _process(qid, card):
    try:
        note_id = send(card)
    except AnkiUnavailable:
        return "pending", "Anki is closed. The card will be added when Anki opens."
    except Exception as e:
        with connect() as conn:
            conn.execute("UPDATE anki_queue SET status='error', error=? WHERE id=?", (str(e), qid))
        return "error", str(e)
    with connect() as conn:
        conn.execute("UPDATE anki_queue SET status='added', note_id=? WHERE id=?", (note_id, qid))
    _schedule_sync()
    return "added", note_id


def queued_words(words):
    """The words among `words` that have a card waiting in the queue (Anki was closed)."""
    with connect() as conn:
        rows = conn.execute("SELECT payload FROM anki_queue WHERE status='pending'").fetchall()
    waiting = {json.loads(r["payload"]).get("expression") for r in rows}
    return [w for w in words if w in waiting]


def pending_count():
    with connect() as conn:
        return conn.execute("SELECT COUNT(*) FROM anki_queue WHERE status='pending'").fetchone()[0]


def _retry_loop():
    while True:
        time.sleep(RETRY_S)
        with connect() as conn:
            rows = conn.execute("SELECT id, payload FROM anki_queue WHERE status='pending' ORDER BY id").fetchall()
        for r in rows:
            status, _ = _process(r["id"], json.loads(r["payload"]))
            if status == "pending":
                break  # Anki still closed
            log.info("queued card %s: %s", r["id"], status)


def start_retry_thread():
    threading.Thread(target=_retry_loop, daemon=True, name="anki-retry").start()


def deck_names():
    """Decks in Anki, or [] when Anki is closed."""
    try:
        return sorted(invoke("deckNames"))
    except Exception:
        return []


# ---------- "already in Anki?" check, shown next to each dictionary entry ----------
# Field names that usually hold the word, searched in every note type and every deck.
WORD_FIELDS = ("Expression", "Word", "Vocab", "VocabKanji", "Term", "Front", "Key", "Kanji")
_known_cache = {}  # word -> (time, decks)
KNOWN_TTL_S = 120


def _search_term(field, word):
    value = word.replace("\\", "\\\\").replace('"', '\\"').replace("*", "\\*").replace("_", "\\_")
    return f'"{field}:{value}"'


def _word_fields():
    """Fields to search: the ones filled with {expression} in Mimizuku's formats, plus common names."""
    fields = list(WORD_FIELDS)
    for fmt in json.loads(db.get_settings()["anki_formats"]).values():
        for field, template in fmt.get("fields", {}).items():
            if template.strip() == "{expression}" and field not in fields:
                fields.append(field)
    return fields


def known_words(words):
    """{word: [decks]} for the words that already have a note in Anki (any deck), merged with
    the cards Mimizuku itself sent, so the answer holds while Anki is closed."""
    found = _anki_known(words)
    for w, decks in _sent_words(words).items():
        found[w] = sorted(set(found.get(w, [])) | set(decks))
    return found


def _sent_words(words):
    """{word: [decks]} for the cards Mimizuku added to Anki itself (from its own queue)."""
    wanted = set(words)
    out = {}
    with connect() as conn:
        rows = conn.execute("SELECT payload FROM anki_queue WHERE status='added'").fetchall()
    for r in rows:
        card = json.loads(r["payload"])
        w = card.get("expression")
        if w in wanted:
            deck = (card.get("format") or {}).get("deck") or "Anki"
            out.setdefault(w, set()).add(deck)
    return {w: sorted(d) for w, d in out.items()}


def _anki_known(words):
    """Words with a note in Anki, asked to Anki itself. {} when Anki is not reachable."""
    now = time.time()
    todo = [w for w in dict.fromkeys(words) if w and now - _known_cache.get(w, (0, None))[0] > KNOWN_TTL_S]
    if todo:
        fields = _word_fields()
        queries = ["(" + " OR ".join(_search_term(f, w) for f in fields) + ")" for w in todo]
        try:
            card_ids = invoke("multi", actions=[{"action": "findCards", "params": {"query": q}} for q in queries])
            card_ids = [r if isinstance(r, list) else r.get("result") or [] for r in card_ids]
            firsts = sorted({c for ids in card_ids for c in ids[:20]})
            deck_of = {c["cardId"]: c["deckName"] for c in invoke("cardsInfo", cards=firsts)} if firsts else {}
        except Exception:
            return {}
        for w, ids in zip(todo, card_ids):
            _known_cache[w] = (now, sorted({deck_of[c] for c in ids[:20] if c in deck_of}))
    return {w: _known_cache[w][1] for w in words if w in _known_cache and _known_cache[w][1]}


def forget_known(word):
    _known_cache.pop(word, None)
