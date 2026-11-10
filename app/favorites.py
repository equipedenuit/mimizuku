"""Favorite lines: saved with their own audio clip (and video frame), their context and their
episode's titles, so they stay playable, translatable and usable for Anki after the episode is
deleted."""
import json
import time

from . import anki, db, feeds, translate
from .db import AUDIO_DIR, FAVORITE_DIR, TRANSCRIPT_DIR, connect

LIST_COLS = ('id, created_at, episode_id, seg_index, start, "end", text, episode_title, podcast_title, youtube, '
             'translation, translation_lang, breakdown, breakdown_lang, words')
CLIP_PAD = 0.25  # anki._clip starts the clip this much before the line


def clip_path(fid):
    return FAVORITE_DIR / f"{fid}.mp3"


def frame_path(fid):
    return FAVORITE_DIR / f"{fid}.jpg"


def _row(r):
    d = dict(r)
    d["youtube"] = bool(d["youtube"])
    d["breakdown"] = json.loads(d["breakdown"]) if d["breakdown"] else None
    d["words"] = json.loads(d["words"]) if d["words"] else _backfill_words(d)
    # The episode can still be opened at this line if its transcript is still there.
    d["episode_available"] = (TRANSCRIPT_DIR / f"{d['episode_id']}.json").exists()
    return d


def _clip_words(seg):
    """[[seconds into the clip, word], ...] for a transcript line."""
    offset = max(0.0, seg["start"] - CLIP_PAD)
    words = seg.get("words") or [{"start": seg["start"], "word": seg["text"]}]
    return [[round(max(0.0, w["start"] - offset), 3), w["word"]] for w in words]


def _backfill_words(fav):
    """Favorites saved before word timings were kept: take them from the transcript while it exists."""
    path = TRANSCRIPT_DIR / f"{fav['episode_id']}.json"
    if not path.exists():
        return None
    seg = next((s for s in json.loads(path.read_text())["segments"] if abs(s["start"] - fav["start"]) < 0.01), None)
    if not seg:
        return None
    words = _clip_words(seg)
    with connect() as conn:
        conn.execute("UPDATE favorites SET words=? WHERE id=?", (json.dumps(words, ensure_ascii=False), fav["id"]))
    return words


def list_all(episode_id=None):
    with connect() as conn:
        if episode_id:
            rows = conn.execute(f"SELECT {LIST_COLS} FROM favorites WHERE episode_id=? ORDER BY start", (episode_id,))
        else:
            rows = conn.execute(f"SELECT {LIST_COLS} FROM favorites ORDER BY created_at DESC")
        return [_row(r) for r in rows]


def get(fid):
    with connect() as conn:
        r = conn.execute(f"SELECT {LIST_COLS}, context FROM favorites WHERE id=?", (fid,)).fetchone()
    if not r:
        raise KeyError(fid)
    d = _row(r)
    d["context"] = json.loads(d["context"])
    return d


def add(episode_id, index):
    segments = json.loads((TRANSCRIPT_DIR / f"{episode_id}.json").read_text())["segments"]
    if not 0 <= index < len(segments):
        raise ValueError("No such line.")
    seg = segments[index]
    before, after = translate.context_of(segments, index)
    with connect() as conn:
        old = conn.execute("SELECT id FROM favorites WHERE episode_id=? AND start=?", (episode_id, seg["start"])).fetchone()
        if old:
            return get(old["id"])
        e = conn.execute("SELECT e.title, e.audio_url, p.title AS podcast_title FROM episodes e "
                         "JOIN podcasts p ON p.id = e.podcast_id WHERE e.id=?", (episode_id,)).fetchone()
        if not e:
            raise KeyError(episode_id)
    youtube = feeds.is_youtube(e["audio_url"] or "")
    lang = db.get_settings()["translation_language"]
    # Cut the media first: if the audio is missing, nothing is saved.
    clip = anki._clip(episode_id, seg["start"], seg["end"])
    frame = anki._frame(episode_id, (seg["start"] + seg["end"]) / 2) if youtube else None
    with connect() as conn:
        cur = conn.execute(
            'INSERT INTO favorites(created_at, episode_id, seg_index, start, "end", text, context, episode_title, '
            "podcast_title, youtube, translation, translation_lang, words) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (time.time(), episode_id, index, seg["start"], seg["end"], seg["text"],
             json.dumps({"before": before, "after": after}, ensure_ascii=False), e["title"], e["podcast_title"],
             int(youtube), translate.cached_translation(episode_id, index, lang), lang,
             json.dumps(_clip_words(seg), ensure_ascii=False)))
        fid = cur.lastrowid
    clip_path(fid).write_bytes(clip)
    if frame:
        frame_path(fid).write_bytes(frame)
    return get(fid)


def delete(fid):
    with connect() as conn:
        conn.execute("DELETE FROM favorites WHERE id=?", (fid,))
    clip_path(fid).unlink(missing_ok=True)
    frame_path(fid).unlink(missing_ok=True)


def translation(fid):
    f = get(fid)
    lang = db.get_settings()["translation_language"]
    if f["translation"] and f["translation_lang"] == lang:
        return f["translation"]
    text = (translate.cached_translation(f["episode_id"], f["seg_index"], lang)
            or translate.translate_text(f["text"], f["context"]["before"], f["context"]["after"], lang))
    with connect() as conn:
        conn.execute("UPDATE favorites SET translation=?, translation_lang=? WHERE id=?", (text, lang, fid))
    return text


def breakdown(fid):
    f = get(fid)
    lang = db.get_settings()["translation_language"]
    if f["breakdown"] and f["breakdown_lang"] == lang:
        return f["breakdown"]
    data = translate.breakdown(f["text"], f["context"]["before"], f["context"]["after"], lang)
    with connect() as conn:
        conn.execute("UPDATE favorites SET breakdown=?, breakdown_lang=? WHERE id=?",
                     (json.dumps(data, ensure_ascii=False), lang, fid))
    return data
