"""Lapis notes through AnkiConnect (Anki on this PC). Cards wait in a queue while Anki is closed."""
import base64
import hashlib
import json
import logging
import subprocess
import threading
import time
import urllib.parse
import urllib.request

from .db import AUDIO_DIR, connect

ANKICONNECT = "http://127.0.0.1:8765"
LOCAL_AUDIO = "http://127.0.0.1:5050/"  # "Local Audio Server for Yomichan" add-on
DECK = "Podcasts"  # fallback; the deck normally comes with each card (see server.add_card)
MODEL = "Lapis"
TAGS = ["Podcasts"]
RETRY_S = 60

log = logging.getLogger("anki")


class AnkiUnavailable(Exception):
    pass


def invoke(action, **params):
    body = json.dumps({"action": action, "version": 6, "params": params}).encode()
    try:
        with urllib.request.urlopen(ANKICONNECT, body, timeout=15) as r:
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
        raise FileNotFoundError("episode audio not found")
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


def send(card):
    """Create the note now. Raises AnkiUnavailable if Anki is not running."""
    invoke("version")
    deck = card.get("deck") or DECK
    if deck not in invoke("deckNames"):
        invoke("createDeck", deck=deck)
    key = hashlib.sha1(f"{card['episode_id']}{card['start']}{card['expression']}".encode()).hexdigest()[:12]
    sentence_audio = f"podcast_{key}.mp3"
    _store(sentence_audio, _clip(card["episode_id"], card["start"], card["end"]))
    word_audio = ""
    if (data := _word_audio(card["expression"], card["reading"])) is not None:
        word_audio = f"podcast_word_{key}.mp3"
        _store(word_audio, data)
    picture = ""
    if (frame := _frame(card["episode_id"], (card["start"] + card["end"]) / 2)) is not None:
        picture = f"podcast_{key}.jpg"
        _store(picture, frame)
    fields = {
        "Expression": card["expression"],
        "ExpressionReading": card["reading"],
        "ExpressionFurigana": _furigana(card["expression"], card["reading"]),
        "ExpressionAudio": f"[sound:{word_audio}]" if word_audio else "",
        "Sentence": card["sentence_html"],
        "SentenceAudio": f"[sound:{sentence_audio}]",
        "Glossary": card["glossary_html"],
        "Picture": f'<img src="{picture}">' if picture else "",
        "IsWordAndSentenceCard": "Y",  # same card type as the Hachidori notes
        "MiscInfo": card.get("source", ""),
    }
    return invoke("addNote", note={
        "deckName": deck, "modelName": MODEL, "fields": fields, "tags": TAGS,
        "options": {"allowDuplicate": False, "duplicateScope": "deck"},
    })


def enqueue(card):
    """Try to add now; keep it queued if Anki is closed. Returns (status, detail)."""
    with connect() as conn:
        qid = conn.execute("INSERT INTO anki_queue(created_at, payload) VALUES (?,?)",
                           (time.time(), json.dumps(card, ensure_ascii=False))).lastrowid
    return _process(qid, card)


def _process(qid, card):
    try:
        note_id = send(card)
    except AnkiUnavailable:
        return "pending", "Anki is closed: the card will be added when it opens"
    except Exception as e:
        with connect() as conn:
            conn.execute("UPDATE anki_queue SET status='error', error=? WHERE id=?", (str(e), qid))
        return "error", str(e)
    with connect() as conn:
        conn.execute("UPDATE anki_queue SET status='added', note_id=? WHERE id=?", (note_id, qid))
    return "added", note_id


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
