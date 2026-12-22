"""SQLite storage shared by the server and the transcription worker."""
import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
DB_PATH = DATA / "podcasts.db"
DICT_DB_PATH = DATA / "dictionaries.db"
AUDIO_DIR = DATA / "audio"
TRANSCRIPT_DIR = DATA / "transcripts"
DICT_ZIP_DIR = DATA / "dict-zips"
FAVORITE_DIR = DATA / "favorites"   # audio clip (and video frame) of each favorite line

SCHEMA = """
CREATE TABLE IF NOT EXISTS podcasts (
    id INTEGER PRIMARY KEY,
    feed_url TEXT UNIQUE NOT NULL,
    title TEXT, author TEXT, image TEXT, description TEXT,
    refreshed_at REAL
);
CREATE TABLE IF NOT EXISTS episodes (
    id TEXT PRIMARY KEY,               -- sha1(podcast feed + guid)
    podcast_id INTEGER NOT NULL REFERENCES podcasts(id) ON DELETE CASCADE,
    guid TEXT, title TEXT, description TEXT, image TEXT,
    pub_date REAL, duration REAL, audio_url TEXT,
    status TEXT NOT NULL DEFAULT 'new', -- new | queued | downloading | transcribing | done | error
    progress REAL NOT NULL DEFAULT 0,
    error TEXT,
    queued_at REAL, transcribed_at REAL
);
CREATE INDEX IF NOT EXISTS episodes_podcast ON episodes(podcast_id, pub_date DESC);
CREATE TABLE IF NOT EXISTS activity (
    day TEXT NOT NULL, episode_id TEXT NOT NULL,   -- immersion time per local day and episode
    seconds REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (day, episode_id)
);
CREATE TABLE IF NOT EXISTS positions (
    episode_id TEXT PRIMARY KEY,       -- where listening stopped, shared by every device
    seconds REAL NOT NULL, updated_at REAL NOT NULL  -- milliseconds, from the device
);
CREATE TABLE IF NOT EXISTS lookups (
    ts REAL NOT NULL, day TEXT NOT NULL, word TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS translations (
    episode_id TEXT NOT NULL, seg_index INTEGER NOT NULL, lang TEXT NOT NULL,
    text TEXT NOT NULL,
    PRIMARY KEY (episode_id, seg_index, lang)
);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS favorites (
    id INTEGER PRIMARY KEY AUTOINCREMENT, -- never reused: a queued Anki card may point to a deleted one
    created_at REAL NOT NULL,
    episode_id TEXT NOT NULL, seg_index INTEGER NOT NULL,
    start REAL NOT NULL, "end" REAL NOT NULL,
    text TEXT NOT NULL,
    context TEXT NOT NULL,             -- JSON {"before": [...], "after": [...]}: lines around it
    episode_title TEXT, podcast_title TEXT,
    youtube INTEGER NOT NULL DEFAULT 0,
    translation TEXT, translation_lang TEXT,
    breakdown TEXT, breakdown_lang TEXT, -- JSON from translate.breakdown()
    UNIQUE (episode_id, start)
);
CREATE TABLE IF NOT EXISTS anki_queue (
    id INTEGER PRIMARY KEY,
    created_at REAL NOT NULL,
    payload TEXT NOT NULL,             -- JSON of the card request
    status TEXT NOT NULL DEFAULT 'pending', -- pending | added | error
    error TEXT, note_id INTEGER
);
"""


def connect(path=DB_PATH):
    DATA.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=30, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init():
    for d in (AUDIO_DIR, TRANSCRIPT_DIR, DICT_ZIP_DIR, FAVORITE_DIR):
        d.mkdir(parents=True, exist_ok=True)
    with connect() as conn:
        conn.executescript(SCHEMA)
        # Deleted podcast episodes stay as hidden rows, so a feed refresh does not bring them back.
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(episodes)")}
        if "deleted" not in cols:
            conn.execute("ALTER TABLE episodes ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0")
        # Word timings of favorite lines (JSON [[seconds into the clip, word], ...]), for highlighting.
        if "words" not in {r["name"] for r in conn.execute("PRAGMA table_info(favorites)")}:
            conn.execute("ALTER TABLE favorites ADD COLUMN words TEXT")
        # The YouTube channel of each video, and whether an episode was played to the end
        # (or marked as played by hand).
        if "channel" not in cols:
            conn.execute("ALTER TABLE episodes ADD COLUMN channel TEXT")
            # Videos added before: the channel is the first line of their description.
            for r in conn.execute("SELECT id, description FROM episodes WHERE audio_url LIKE 'https://www.youtube.com/%'").fetchall():
                ch = (r["description"] or "").split("\n", 1)[0].strip()
                if ch:
                    conn.execute("UPDATE episodes SET channel=? WHERE id=?", (ch, r["id"]))
        if "played" not in cols:
            conn.execute("ALTER TABLE episodes ADD COLUMN played INTEGER NOT NULL DEFAULT 0")


# Default note format: Lapis (https://github.com/donkuri/lapis). Values are templates using
# the markers listed in anki.MARKERS; any other text is copied as-is.
DEFAULT_ANKI_FIELDS = {
    "Expression": "{expression}",
    "ExpressionReading": "{reading}",
    "ExpressionFurigana": "{furigana}",
    "ExpressionAudio": "{word-audio}",
    "Sentence": "{sentence}",
    "SentenceAudio": "{sentence-audio}",
    "Glossary": "{glossary}",
    "Picture": "{picture}",
    "IsWordAndSentenceCard": "Y",
    "MiscInfo": "{source}",
}

# One card format per source, like Hoshi Reader's formats: deck, note type and field templates.
DEFAULT_ANKI_FORMATS = {
    "podcast": {"deck": "Podcasts", "model": "Lapis", "fields": DEFAULT_ANKI_FIELDS},
    "youtube": {"deck": "YouTube", "model": "Lapis", "fields": DEFAULT_ANKI_FIELDS},
}

SETTING_DEFAULTS = {
    "anki_url": "http://127.0.0.1:8765",  # AnkiConnect address
    "anki_key": "",                        # AnkiConnect API key, if one is set
    "anki_formats": json.dumps(DEFAULT_ANKI_FORMATS, ensure_ascii=False),
    "anki_tags": "Mimizuku",
    "anki_allow_duplicates": "0",
    "anki_auto_sync": "1",                # sync with AnkiWeb after adding cards, so they reach the phone
    "dict_colors": "{}",
    "transcription_engine": "whisper",     # "whisper" (local GPU) or "mai" (MAI-Transcribe-2 online)
    "openrouter_key": "",                  # OpenRouter API key (MAI-Transcribe and translations)
    "translation_language": "English",     # target language of on-demand line translations
    "translation_model": "anthropic/claude-haiku-5.5",  # OpenRouter model used to translate                   # {dictionary title: badge colour}, kept when the order changes
}

# Badge colours for dictionaries: muted, far apart in hue, readable with white text.
DICT_COLORS = ["#3d78a8", "#b8553f", "#2f8a76", "#8a5fb0", "#a8742a", "#b04a78", "#5f8a3a", "#6e6a62"]


def get_settings():
    with connect() as conn:
        saved = {r["key"]: r["value"] for r in conn.execute("SELECT key, value FROM settings")}
    return {k: saved.get(k, v) for k, v in SETTING_DEFAULTS.items()}


def set_settings(values):
    with connect() as conn:
        for k, v in values.items():
            if k in SETTING_DEFAULTS:
                conn.execute("INSERT INTO settings(key, value) VALUES (?, ?) "
                             "ON CONFLICT(key) DO UPDATE SET value=excluded.value", (k, str(v)))
