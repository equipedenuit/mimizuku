"""HTTP server for the iPhone web app. Light: the GPU is only used by the worker it spawns."""
import fcntl
import gzip
import json
import logging
import mimetypes
import os
import shutil
import sqlite3
import subprocess
import threading
import time
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from . import anki, audiobooks, db, dictionary, favorites, feeds, stats
from .db import AUDIO_DIR, DATA, DICT_DB_PATH, DICT_ZIP_DIR, ROOT, TRANSCRIPT_DIR, connect

log = logging.getLogger("server")
WEB = ROOT / "web"
FEED_REFRESH_S = 6 * 3600

app = FastAPI(title="Podcast Reader")


class TextGzip:
    """Sets how long phones keep the static files, and gzips JSON and text answers (a dictionary lookup can weigh 200 KB, 15 KB once compressed).
    Media, images and range requests pass through untouched, so seeking keeps working."""
    TYPES = ("application/json", "application/manifest+json", "text/html", "text/css", "text/javascript", "text/plain")

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        accepts_gzip = b"gzip" in dict(scope["headers"]).get(b"accept-encoding", b"")
        start, chunks, passthrough = None, [], False
        cache = None
        if scope["path"].startswith("/static/"):
            # Files loaded with ?v=N change name at each release, so phones may keep them for good.
            versioned = scope["query_string"].startswith(b"v=")
            cache = b"public, max-age=31536000, immutable" if versioned else b"public, max-age=86400"

        async def wrapped(msg):
            nonlocal start, passthrough
            if msg["type"] == "http.response.start":
                if cache and msg["status"] == 200:
                    msg = {**msg, "headers": [*msg.get("headers", []), (b"cache-control", cache)]}
                headers = {k.lower(): v for k, v in msg.get("headers", [])}
                ctype = headers.get(b"content-type", b"").split(b";")[0].decode()
                if accepts_gzip and msg["status"] == 200 and ctype in self.TYPES and b"content-encoding" not in headers:
                    start = msg
                else:
                    passthrough = True
                    await send(msg)
                return
            if passthrough or start is None or msg["type"] != "http.response.body":
                return await send(msg)
            chunks.append(msg.get("body", b""))
            if msg.get("more_body"):
                return
            body = b"".join(chunks)
            headers = [(k, v) for k, v in start.get("headers", []) if k.lower() != b"content-length"]
            if len(body) > 1024:
                body = gzip.compress(body, 5)
                headers += [(b"content-encoding", b"gzip"), (b"vary", b"Accept-Encoding")]
            headers.append((b"content-length", str(len(body)).encode()))
            await send({**start, "headers": headers})
            await send({"type": "http.response.body", "body": body})

        await self.app(scope, receive, wrapped)


app.add_middleware(TextGzip)
app.mount("/static", StaticFiles(directory=WEB), name="static")


@app.on_event("startup")
def startup():
    db.init()
    # A preview copy of the app (another branch on another port) shares the data but leaves
    # the background jobs (Anki queue, feed refresh) to the main instance.
    if os.environ.get("MIMIZUKU_PREVIEW"):
        return
    anki.start_retry_thread()

    def refresher():
        while True:
            feeds.refresh_all(log.warning)
            time.sleep(FEED_REFRESH_S)
    threading.Thread(target=refresher, daemon=True, name="feeds").start()


@app.get("/")
def index():
    return FileResponse(WEB / "index.html", headers={"Cache-Control": "no-cache"})


@app.get("/sw.js")
def service_worker():
    return FileResponse(WEB / "sw.js", media_type="text/javascript", headers={"Cache-Control": "no-cache"})


@app.get("/mimizuku.apk")
def android_app():
    """The Android app, built by android/build.sh."""
    path = ROOT / "android" / "build" / "mimizuku.apk"
    if not path.exists():
        raise HTTPException(404, "The Android app is not built on this computer.")
    return FileResponse(path, media_type="application/vnd.android.package-archive", filename="mimizuku.apk",
                        headers={"Cache-Control": "no-cache"})


@app.get("/manifest.webmanifest")
def manifest():
    return FileResponse(WEB / "manifest.webmanifest", media_type="application/manifest+json")


# ---------- worker ----------

def worker_running():
    with open(DATA / "worker.lock", "a") as f:
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return True
        fcntl.flock(f, fcntl.LOCK_UN)
        return False


def ensure_worker():
    if not worker_running():
        subprocess.Popen([str(ROOT / "run-worker.sh")], start_new_session=True,
                         stdout=open(DATA / "worker.log", "a"), stderr=subprocess.STDOUT)


@app.get("/api/status")
def status():
    return {"worker": worker_running(), "anki_pending": anki.pending_count()}


# ---------- podcasts & episodes ----------

@app.get("/api/podcasts")
def podcasts():
    with connect() as conn:
        rows = conn.execute(
            "SELECT p.*, COUNT(e.id) AS episodes, SUM(e.status='done') AS transcribed, MAX(e.pub_date) AS latest "
            "FROM podcasts p LEFT JOIN episodes e ON e.podcast_id = p.id AND e.deleted = 0 "
            "GROUP BY p.id ORDER BY latest DESC")
        return [dict(r) for r in rows]


@app.post("/api/podcasts")
async def add_podcast(request: Request):
    return await run_in_threadpool(_add_podcast, (await request.json()).get("link", ""))


def _add_podcast(link):
    try:
        if (list_id := feeds.youtube_playlist_id(link)):
            return {"id": feeds.add_youtube_playlist(list_id)}
        if (path := feeds.youtube_channel_path(link)):
            return {"id": feeds.add_youtube_channel(path.removeprefix("channel/"))}
        if feeds.youtube_id(link):
            # Added to the list only: Transcribe downloads and transcribes it when wanted.
            pid, eid = feeds.add_youtube_video(link)
            return {"id": pid, "episode": eid}
        pid = feeds.refresh(feeds.resolve_feed_url(link))
    except Exception as e:
        raise HTTPException(400, str(e))
    return {"id": pid}


@app.post("/api/podcasts/{pid}/refresh")
def refresh_podcast(pid: int):
    with connect() as conn:
        row = conn.execute("SELECT feed_url FROM podcasts WHERE id=?", (pid,)).fetchone()
    if not row:
        raise HTTPException(404)
    if row["feed_url"] != feeds.YOUTUBE_FEED and not audiobooks.is_book(row["feed_url"]):
        feeds.refresh(row["feed_url"])
    return {"ok": True}


@app.delete("/api/podcasts/{pid}")
def delete_podcast(pid: int):
    with connect() as conn:
        ids = [r["id"] for r in conn.execute("SELECT id FROM episodes WHERE podcast_id=?", (pid,))]
        feed = conn.execute("SELECT feed_url FROM podcasts WHERE id=?", (pid,)).fetchone()
        conn.execute("DELETE FROM podcasts WHERE id=?", (pid,))
    for eid in ids:
        _delete_episode_files(eid)
    if feed:
        audiobooks.delete_cover(feed["feed_url"])
    return {"ok": True}


EPISODE_COLS = "id, podcast_id, title, image, pub_date, duration, status, progress, error, channel, played, transcribed_at"


def _delete_episode_files(eid):
    with connect() as conn:
        conn.execute("DELETE FROM positions WHERE episode_id=?", (eid,))
    for f in [*AUDIO_DIR.glob(f"{eid}.*"), TRANSCRIPT_DIR / f"{eid}.json"]:
        f.unlink(missing_ok=True)


@app.delete("/api/episodes/{eid}")
def delete_episode(eid: str):
    """Remove an episode and its audio/video and transcript. A video or a chapter added by hand is removed for good
    (it can be added again by its link or file); a podcast or playlist episode is hidden, so a refresh doesn't
    bring it back."""
    with connect() as conn:
        e = conn.execute("SELECT e.podcast_id, e.audio_url, e.status, p.feed_url FROM episodes e "
                         "JOIN podcasts p ON p.id = e.podcast_id WHERE e.id=?", (eid,)).fetchone()
        if not e:
            raise HTTPException(404)
        if e["status"] in ("downloading", "transcribing"):
            raise HTTPException(409, "This episode is being transcribed. Try again in a moment.")
        if e["feed_url"] == feeds.YOUTUBE_FEED or audiobooks.is_book(e["feed_url"]):  # added by hand: removed for good
            conn.execute("DELETE FROM episodes WHERE id=?", (eid,))
            # An empty YouTube list or audiobook disappears from the library.
            if not conn.execute("SELECT 1 FROM episodes WHERE podcast_id=?", (e["podcast_id"],)).fetchone():
                conn.execute("DELETE FROM podcasts WHERE id=?", (e["podcast_id"],))
                audiobooks.delete_cover(e["feed_url"])
        else:
            conn.execute("UPDATE episodes SET deleted=1, status='new', progress=0, error=NULL WHERE id=?", (eid,))
    _delete_episode_files(eid)
    return {"ok": True, "podcast_id": e["podcast_id"]}


@app.post("/api/episodes/{eid}/played")
async def set_played(eid: str, request: Request):
    played = bool((await request.json()).get("played", True))
    with connect() as conn:
        if not conn.execute("UPDATE episodes SET played=? WHERE id=?", (int(played), eid)).rowcount:
            raise HTTPException(404)
    return {"played": played}


@app.get("/api/podcasts/{pid}/episodes")
def episodes(pid: int, offset: int = 0, limit: int = 50):
    with connect() as conn:
        p = conn.execute("SELECT * FROM podcasts WHERE id=?", (pid,)).fetchone()
        if not p:
            raise HTTPException(404)
        rows = conn.execute(f"SELECT {EPISODE_COLS}, po.seconds AS position, po.updated_at AS position_at FROM episodes "
                            "LEFT JOIN positions po ON po.episode_id = id WHERE podcast_id=? AND deleted=0 "
                            "ORDER BY pub_date DESC LIMIT ? OFFSET ?", (pid, limit, offset))
        return {"podcast": dict(p), "episodes": [dict(r) for r in rows]}


@app.get("/api/episodes/{eid}")
def episode(eid: str):
    with connect() as conn:
        e = conn.execute(f"SELECT {EPISODE_COLS}, description, audio_url FROM episodes WHERE id=?", (eid,)).fetchone()
        if not e:
            raise HTTPException(404)
        p = conn.execute("SELECT id, title, image, feed_url FROM podcasts WHERE id=?", (e["podcast_id"],)).fetchone()
        # The chapter that follows in an audiobook: it plays next.
        after = conn.execute("SELECT id FROM episodes WHERE podcast_id=? AND deleted=0 AND pub_date < ? ORDER BY pub_date DESC LIMIT 1",
                             (e["podcast_id"], e["pub_date"])).fetchone() if audiobooks.is_book(p["feed_url"]) else None
        pos = conn.execute("SELECT seconds, updated_at FROM positions WHERE episode_id=?", (eid,)).fetchone()
    e = dict(e)
    e["podcast"] = dict(p)
    e["next"] = after["id"] if after else None
    e["position"], e["position_at"] = (pos["seconds"], pos["updated_at"]) if pos else (0, 0)
    e["local_audio"] = any(not p.name.endswith(".part") for p in AUDIO_DIR.glob(f"{eid}.*"))
    e["media"] = "video" if feeds.is_youtube(e["audio_url"] or "") else "audio"
    return e


@app.get("/api/resume")
def resume():
    """The last episode listened to, unless it is finished: shown at the top of the library."""
    with connect() as conn:
        e = conn.execute("SELECT e.id, e.title, e.duration, p.title AS podcast, COALESCE(NULLIF(e.image, ''), p.image) AS image, po.seconds AS position FROM positions po "
                         "JOIN episodes e ON e.id = po.episode_id JOIN podcasts p ON p.id = e.podcast_id "
                         "WHERE e.deleted = 0 AND e.played = 0 AND po.seconds > 5 AND e.duration - po.seconds > 20 "
                         "ORDER BY po.updated_at DESC LIMIT 1").fetchone()
    return dict(e) if e else None


@app.post("/api/positions")
async def save_positions(request: Request):
    """Body: {episode id: [seconds, time in ms], ...}. The latest one wins, whatever the device."""
    with connect() as conn:
        for eid, (seconds, at) in (await request.json()).items():
            conn.execute("INSERT INTO positions(episode_id, seconds, updated_at) VALUES (?,?,?) "
                         "ON CONFLICT(episode_id) DO UPDATE SET seconds=excluded.seconds, updated_at=excluded.updated_at "
                         "WHERE excluded.updated_at > positions.updated_at", (str(eid), float(seconds), float(at)))
    return {"ok": True}


@app.get("/api/episodes/{eid}/transcript")
def transcript(eid: str, v: str = ""):
    """With ?v=<transcription time>, the phone keeps the file: reopening an episode is then immediate."""
    path = TRANSCRIPT_DIR / f"{eid}.json"
    if not path.exists():
        raise HTTPException(404, "This episode is not transcribed yet.")
    return FileResponse(path, media_type="application/json",
                        headers={"Cache-Control": "private, max-age=31536000, immutable" if v else "no-cache"})


@app.post("/api/episodes/{eid}/translate")
async def translate(eid: str, request: Request):
    from . import translate as tr
    index = int((await request.json()).get("index", -1))
    try:
        return {"text": await run_in_threadpool(tr.translate_line, eid, index), "language": db.get_settings()["translation_language"]}
    except FileNotFoundError:
        raise HTTPException(404, "This episode is not transcribed yet.")
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(503, str(e))  # not 502: the app reads 502 as an Anki answer


@app.get("/api/episodes/{eid}/translations")
def translations(eid: str):
    """All cached translations of an episode, in the current translation language."""
    from . import translate as tr
    return tr.all_translations(eid)


@app.post("/api/episodes/{eid}/translate-range")
async def translate_range(eid: str, request: Request):
    """Translate up to 20 lines from `start` in one request (the app calls it again for the rest)."""
    from . import translate as tr
    body = await request.json()
    try:
        return await run_in_threadpool(tr.translate_range, eid, int(body.get("start", -1)), int(body.get("count", tr.BATCH_SIZE)))
    except FileNotFoundError:
        raise HTTPException(404, "This episode is not transcribed yet.")
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(503, str(e))


@app.post("/api/episodes/{eid}/transcribe")
def transcribe(eid: str):
    with connect() as conn:
        cur = conn.execute("UPDATE episodes SET status='queued', progress=0, error=NULL, "
                           "queued_at=strftime('%s','now') WHERE id=? AND status IN ('new','error')", (eid,))
        if not cur.rowcount and not conn.execute("SELECT 1 FROM episodes WHERE id=?", (eid,)).fetchone():
            raise HTTPException(404)
    ensure_worker()
    return {"ok": True}


@app.post("/api/podcasts/{pid}/transcribe")
def transcribe_all(pid: int):
    """Every chapter of an audiobook, in order. Podcasts and channels are left out: they can hold hundreds of hours."""
    with connect() as conn:
        p = conn.execute("SELECT feed_url FROM podcasts WHERE id=?", (pid,)).fetchone()
        if not p or not audiobooks.is_book(p["feed_url"]):
            raise HTTPException(404)
        n = conn.execute("UPDATE episodes SET status='queued', progress=0, error=NULL, queued_at=strftime('%s','now') "
                         "WHERE podcast_id=? AND deleted=0 AND status IN ('new','error')", (pid,)).rowcount
    if n:
        ensure_worker()
    return {"queued": n}


@app.get("/api/episodes/{eid}/audio")
def audio(eid: str):
    path = next((p for p in AUDIO_DIR.glob(f"{eid}.*") if not p.name.endswith(".part")), None)
    if path is None:
        with connect() as conn:
            e = conn.execute("SELECT audio_url FROM episodes WHERE id=?", (eid,)).fetchone()
        if not e or audiobooks.is_book(e["audio_url"]):
            raise HTTPException(404, "The audio is not on this computer.")
        if feeds.is_youtube(e["audio_url"] or ""):
            raise HTTPException(404, "This video is not downloaded yet.")  # YouTube can't be streamed directly
        return RedirectResponse(e["audio_url"])  # not downloaded yet: stream from the podcast host
    # FileResponse answers Range requests, which iOS Safari needs to play and seek audio.
    return FileResponse(path, media_type=mimetypes.guess_type(path.name)[0] or "audio/mp4")


# ---------- audiobooks ----------

_books = {}  # imports of this session, by upload: {"running", "message", "id" or "error"}


@app.post("/api/audiobooks")
async def audiobook_start():
    return {"upload": await run_in_threadpool(audiobooks.new_upload)}


@app.post("/api/audiobooks/{uid}/part")
async def audiobook_part(uid: str, request: Request, file: int, offset: int):
    """A part of a file, as the raw body: large books never sit whole in memory, and a part that was lost is sent again."""
    if int(request.headers.get("content-length") or 0) > 32 * 1024 * 1024 or file < 0 or offset < 0:
        raise HTTPException(413, "This part is too large.")
    data = await request.body()
    try:
        await run_in_threadpool(audiobooks.write_part, uid, file, offset, data)
    except FileNotFoundError as e:
        raise HTTPException(404, str(e))
    except (OSError, ValueError) as e:
        raise HTTPException(400, str(e))
    return {"ok": True}


@app.post("/api/audiobooks/{uid}/import")
async def audiobook_import(uid: str, request: Request):
    """Body: {names: [file names], title}. Cutting a long book takes a while: follow it with the GET below."""
    body = await request.json()
    names = [Path(str(n)).name for n in body.get("names", [])]
    if uid in _books:  # asked again after a lost answer
        return _books[uid]
    try:
        folder = audiobooks.upload_dir(uid)
    except FileNotFoundError as e:
        raise HTTPException(404, str(e))
    if not names or any(not (folder / str(i)).exists() for i in range(len(names))):
        raise HTTPException(400, "The files did not arrive whole. Import them again.")
    state = _books[uid] = {"running": True, "message": "Reading the files"}

    def run():
        try:
            state["id"] = audiobooks.create(uid, names, str(body.get("title") or ""), lambda m: state.update(message=m))
        except Exception as e:
            log.exception("audiobook import failed")
            state["error"] = str(e) or "The audiobook cannot be imported."
        finally:
            state["running"] = False
    threading.Thread(target=run, daemon=True).start()
    return state


@app.get("/api/audiobooks/{uid}")
def audiobook_state(uid: str):
    if uid not in _books:
        raise HTTPException(404, "The import stopped. Import the files again.")
    return _books[uid]


@app.get("/api/covers/{book}")
def audiobook_cover(book: str):
    path = audiobooks.cover_path(book)
    if not path or not path.exists():
        raise HTTPException(404)
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=31536000, immutable"})


# ---------- favorite lines ----------

@app.get("/api/favorites")
def favorite_list(episode: str = ""):
    return favorites.list_all(episode or None)


@app.post("/api/favorites")
async def favorite_add(request: Request):
    body = await request.json()
    try:
        return await run_in_threadpool(favorites.add, str(body.get("episode_id", "")), int(body.get("index", -1)))
    except FileNotFoundError:
        raise HTTPException(404, "The transcript or audio of this episode is not on this computer.")
    except (KeyError, ValueError):
        raise HTTPException(400, "No such line.")


@app.delete("/api/favorites/{fid}")
def favorite_delete(fid: int):
    favorites.delete(fid)
    return {"ok": True}


@app.get("/api/favorites/{fid}/audio")
def favorite_audio(fid: int):
    path = favorites.clip_path(fid)
    if not path.exists():
        raise HTTPException(404)
    return FileResponse(path, media_type="audio/mpeg")


def _favorite_call(fn, fid):
    try:
        return fn(fid)
    except KeyError:
        raise HTTPException(404)
    except Exception as e:
        raise HTTPException(503, str(e))


@app.post("/api/favorites/{fid}/translate")
def favorite_translate(fid: int):
    return {"text": _favorite_call(favorites.translation, fid)}


@app.post("/api/favorites/{fid}/breakdown")
def favorite_breakdown(fid: int):
    return _favorite_call(favorites.breakdown, fid)


# ---------- dictionary ----------

@app.get("/api/lookup")
def lookup(q: str):
    length, entries = dictionary.lookup(q)
    if entries:
        stats.add_lookup(q[:length] if length else entries[0].get("expression", ""))
    return {"length": length, "entries": entries}


# ---------- immersion stats ----------

@app.post("/api/stats/listen")
async def stats_listen(request: Request):
    body = await request.json()
    stats.add_listening(str(body.get("episode_id", "")), body.get("seconds", 0))
    return {"ok": True}


@app.get("/api/stats/period")
def stats_period(kind: str = "week", start: str = ""):
    try:
        return stats.period(kind, start or None)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/api/stats")
def stats_summary():
    return stats.summary()


@app.get("/api/dictionaries")
def dictionaries():
    """Dictionaries with their badge colour. A dictionary gets its colour once, the first one no
    other dictionary uses, so colours stay put when the order changes."""
    dicts = dictionary.dictionaries(include_disabled=True)
    colors = json.loads(db.get_settings()["dict_colors"])
    changed = False
    for d in sorted(dicts, key=lambda d: d["id"]):  # import order
        if d["title"] not in colors:
            used = set(colors.values())
            free = [c for c in db.DICT_COLORS if c not in used]
            colors[d["title"]] = free[0] if free else db.DICT_COLORS[len(colors) % len(db.DICT_COLORS)]
            changed = True
    if changed:
        db.set_settings({"dict_colors": json.dumps(colors, ensure_ascii=False)})
    for d in dicts:
        d["color"] = colors[d["title"]]
    return dicts


@app.put("/api/dictionaries")
async def update_dictionaries(request: Request):
    """Body: [{"id": 1, "enabled": true}, ...] in display order."""
    order = await request.json()
    conn = sqlite3.connect(DICT_DB_PATH, timeout=30)
    with conn:
        for i, d in enumerate(order):
            conn.execute("UPDATE dictionaries SET priority=?, enabled=? WHERE id=?",
                         (i, 1 if d.get("enabled", True) else 0, int(d["id"])))
    conn.close()
    return dictionary.dictionaries(include_disabled=True)


_import_state = {"running": False, "message": ""}


@app.post("/api/dictionaries/import")
async def import_dictionary(file: UploadFile):
    if _import_state["running"]:
        raise HTTPException(409, "A dictionary import is already running.")
    name = Path(file.filename or "dictionary.zip").name
    if not name.lower().endswith(".zip"):
        raise HTTPException(400, "Choose a Yomitan dictionary file (.zip).")
    dest = DICT_ZIP_DIR / name
    with open(dest, "wb") as f:
        shutil.copyfileobj(file.file, f)

    def run():
        _import_state.update(running=True, message=f"Importing {name}…")
        try:
            title, count = dictionary.import_one(dest)
            _import_state["message"] = f"{title}: {count:,} entries imported"
        except Exception as e:
            dest.unlink(missing_ok=True)
            _import_state["message"] = f"Import failed: {e}"
        finally:
            _import_state["running"] = False
    threading.Thread(target=run, daemon=True).start()
    return {"ok": True}


@app.get("/api/dictionaries/import")
def import_status():
    return _import_state


@app.delete("/api/dictionaries/{dict_id}")
def delete_dictionary(dict_id: int):
    dictionary.delete(dict_id)
    return dictionary.dictionaries(include_disabled=True)


@app.get("/api/dict/{dict_id}/file")
def dict_file(dict_id: int, path: str):
    data = dictionary.dictionary_file(dict_id, path)
    if data is None:
        raise HTTPException(404)
    return Response(data, media_type=mimetypes.guess_type(path)[0] or "application/octet-stream",
                    headers={"Cache-Control": "max-age=604800"})


# ---------- Anki ----------

def _public_settings():
    s = db.get_settings()
    s["anki_formats"] = json.loads(s["anki_formats"])
    s["anki_allow_duplicates"] = s["anki_allow_duplicates"] == "1"
    s["anki_auto_sync"] = s["anki_auto_sync"] == "1"
    s["anki_key"] = "set" if s["anki_key"] else ""  # never send the keys back to the browser
    s["openrouter_key"] = "set" if s["openrouter_key"] else ""
    return s


@app.get("/api/podcast-search")
def podcast_search(q: str):
    try:
        return {"items": feeds.search_podcasts(q.strip())}
    except Exception as e:
        raise HTTPException(503, f"The podcast search failed: {e}")


@app.get("/api/yt/search")
def yt_search(q: str, kind: str = "videos"):
    from . import ytbrowse
    try:
        return {"items": ytbrowse.search(q.strip(), kind)}
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(503, f"The YouTube search failed: {e}")


@app.get("/api/yt/channel/{channel_id}")
def yt_channel(channel_id: str, tab: str = "playlists"):
    from . import ytbrowse
    try:
        return ytbrowse.channel(channel_id, tab)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(503, f"Could not load this channel: {e}")


@app.get("/api/settings")
def get_settings():
    return {**_public_settings(), "anki_markers": anki.MARKERS}


@app.put("/api/settings")
async def put_settings(request: Request):
    values = {}
    for k, v in (await request.json()).items():
        if k == "anki_formats":
            if not isinstance(v, dict) or not all(isinstance(f, dict) for f in v.values()):
                raise HTTPException(400, "anki_formats must be an object")
            values[k] = json.dumps(v, ensure_ascii=False)
        elif k in ("anki_allow_duplicates", "anki_auto_sync"):
            values[k] = "1" if v else "0"
        elif k in ("anki_key", "openrouter_key"):
            values[k] = str(v).strip()  # may be empty: removes the key
        elif str(v).strip():
            values[k] = str(v).strip()
    db.set_settings(values)
    return _public_settings()


@app.post("/api/anki/check")
async def anki_check(request: Request):
    """Try an AnkiConnect address (and key) before saving them."""
    body = await request.json()
    try:
        version = await run_in_threadpool(anki.invoke, "version", url=body.get("url") or None, key=body.get("key"))
        return {"ok": True, "version": version}
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.post("/api/anki/known")
async def anki_known(request: Request):
    """Which of these words already have a note in Anki (and in which decks), or a card waiting in the queue."""
    words = [str(w) for w in (await request.json()).get("words", [])][:50]
    return {"known": await run_in_threadpool(anki.known_words, words), "queued": anki.queued_words(words)}


@app.get("/api/anki/catalog")
def anki_catalog():
    """Decks and note types from Anki ("Fetch decks and models")."""
    try:
        return {"decks": sorted(anki.invoke("deckNames")), "models": sorted(anki.invoke("modelNames"))}
    except Exception as e:
        raise HTTPException(503, f"Anki is not reachable ({e}).")


@app.get("/api/anki/fields")
def anki_fields(model: str):
    try:
        names = anki.invoke("modelFieldNames", modelName=model)
    except anki.AnkiUnavailable as e:
        raise HTTPException(503, f"Anki is not reachable ({e}).")
    except Exception as e:
        raise HTTPException(400, str(e))
    return {"model": model, "fields": anki.guess_fields(model, names)}


@app.post("/api/anki")
async def add_card(request: Request):
    card = await request.json()
    required = ("episode_id", "start", "end", "expression", "reading", "sentence_html", "glossary_html")
    if any(k not in card for k in required):
        raise HTTPException(400, "The card is incomplete.")
    # The deck is chosen now, from the user's settings, so a queued card keeps it.
    with connect() as conn:
        if card.get("favorite_id"):
            row = conn.execute("SELECT youtube FROM favorites WHERE id=?", (card["favorite_id"],)).fetchone()
            youtube = bool(row) and bool(row["youtube"])
        else:
            row = conn.execute("SELECT audio_url FROM episodes WHERE id=?", (card["episode_id"],)).fetchone()
            youtube = bool(row) and feeds.is_youtube(row["audio_url"] or "")
    card["format"] = anki.card_format("youtube" if youtube else "podcast")
    status_, detail = await run_in_threadpool(anki.enqueue, card)
    code = 200 if status_ in ("added", "pending") else 502
    return JSONResponse({"status": status_, "detail": detail}, status_code=code)
