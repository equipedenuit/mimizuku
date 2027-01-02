"""Transcription worker: a separate process started on demand by the server.

Downloads queued episodes, transcribes them on the GPU (same settings as ASB-Auto-Subgen, chosen
from a benchmark against human subtitles), then exits after IDLE_EXIT_S without work so the whole
CUDA context, not just the model, is given back to the GPU.
"""
import fcntl
import json
import logging
import os
import sys
import tempfile
import time
import urllib.parse
import urllib.request

from pathlib import Path

from . import audiobooks, db
from .db import AUDIO_DIR, DATA, TRANSCRIPT_DIR, connect

MODEL = "large-v3"
IDLE_EXIT_S = int(os.environ.get("WORKER_IDLE_EXIT_S", 180))
POLL_S = 3

log = logging.getLogger("worker")


def set_status(eid, status, progress=None, error=None):
    with connect() as conn:
        conn.execute(
            "UPDATE episodes SET status=?, progress=COALESCE(?, progress), error=?, "
            "transcribed_at=CASE WHEN ?='done' THEN strftime('%s','now') ELSE transcribed_at END WHERE id=?",
            (status, progress, error, status, eid))


def next_job():
    with connect() as conn:
        # A whole audiobook can take hours: an episode asked for meanwhile goes first.
        row = conn.execute("SELECT e.* FROM episodes e JOIN podcasts p ON p.id = e.podcast_id WHERE e.status='queued' "
                           "ORDER BY p.feed_url LIKE 'audiobook:%', e.queued_at, e.pub_date DESC LIMIT 1").fetchone()
        return dict(row) if row else None


def download_youtube(ep):
    """Download a YouTube video as an MP4 that iPhones can play (H.264 + AAC, 1080p at most)."""
    import yt_dlp

    dest = AUDIO_DIR / f"{ep['id']}.mp4"
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    with tempfile.TemporaryDirectory(dir=AUDIO_DIR) as tmp:
        def hook(d):
            total = d.get("total_bytes") or d.get("total_bytes_estimate")
            if d.get("status") == "downloading" and total:
                set_status(ep["id"], "downloading", progress=min(d.get("downloaded_bytes", 0) / total, 1))
        opts = {
            "quiet": True, "no_warnings": True, "noplaylist": True,
            "format": "bv*[vcodec^=avc1][height<=1080]+ba[ext=m4a]/b[ext=mp4][vcodec^=avc1]/bv*[height<=1080]+ba/b",
            "merge_output_format": "mp4",
            "outtmpl": str(Path(tmp) / "video.%(ext)s"),
            "progress_hooks": [hook],
        }
        with yt_dlp.YoutubeDL(opts) as ydl:
            ydl.download([ep["audio_url"]])
        out = next(Path(tmp).glob("video.mp4"), None) or next(Path(tmp).glob("video.*"))
        out.replace(dest)
    return dest


def download(ep):
    url = ep["audio_url"]
    if audiobooks.is_book(url):  # already here since it was imported
        path = next(AUDIO_DIR.glob(f"{ep['id']}.*"), None)
        if path is None:
            raise FileNotFoundError("The audio of this chapter is no longer on the computer.")
        return path
    if url.startswith("https://www.youtube.com/watch?v="):
        return download_youtube(ep)
    ext = os.path.splitext(urllib.parse.urlparse(url).path)[1].lower()
    if ext not in (".mp3", ".m4a", ".aac", ".ogg", ".opus", ".wav"):
        ext = ".m4a"
    dest = AUDIO_DIR / f"{ep['id']}{ext}"
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    tmp = dest.with_suffix(dest.suffix + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": "podcast-reader/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r, open(tmp, "wb") as f:
        total = int(r.headers.get("Content-Length") or 0)
        done = 0
        while chunk := r.read(1 << 20):
            f.write(chunk)
            done += len(chunk)
            if total:
                set_status(ep["id"], "downloading", progress=done / total)
    tmp.replace(dest)
    return dest


class Transcriber:
    def __init__(self):
        self.model = None

    def load(self):
        if self.model is None:
            import stable_whisper
            log.info("loading %s on cuda (float16)", MODEL)
            self.model = stable_whisper.load_faster_whisper(MODEL, device="cuda", compute_type="float16")
        return self.model

    def transcribe(self, ep, audio_path):
        if db.get_settings()["transcription_engine"] == "mai":
            return self.transcribe_mai(ep, audio_path)
        model = self.load()
        last = [0.0]

        def progress(seek, total):
            # stable-ts reports seconds processed; throttle DB writes.
            if total and time.monotonic() - last[0] > 1:
                last[0] = time.monotonic()
                set_status(ep["id"], "transcribing", progress=min(seek / total, 0.99))

        result = model.transcribe(
            str(audio_path), language="ja",
            condition_on_previous_text=False,  # avoids empty windows after the first one
            word_timestamps=True, vad=True, verbose=None, progress_callback=progress,
            # default temperature fallback kept: re-decodes looping windows
        )
        segments = []
        for s in result.segments:
            text = s.text.strip()
            if not text:
                continue
            segments.append({
                "start": round(s.start, 3), "end": round(s.end, 3), "text": text,
                "words": [{"start": round(w.start, 3), "end": round(w.end, 3), "word": w.word}
                          for w in (s.words or [])],
            })
        out = TRANSCRIPT_DIR / f"{ep['id']}.json"
        tmp = out.with_suffix(".tmp")
        tmp.write_text(json.dumps({"model": MODEL, "segments": segments}, ensure_ascii=False))
        tmp.replace(out)
        return len(segments)


def _transcribe_mai(self, ep, audio_path):
    """Online engine: no GPU, the transcript comes back with per-character timestamps."""
    from . import mai
    set_status(ep["id"], "transcribing", progress=0.5)
    segments, cost = mai.transcribe(audio_path, db.get_settings()["openrouter_key"], ep.get("duration"))
    if not segments:
        raise RuntimeError("MAI-Transcribe returned no text.")
    log.info("%s: MAI-Transcribe, cost $%s", ep["title"], cost)
    _write_transcript(ep, mai.MODEL, segments)
    return len(segments)


def _write_transcript(ep, model, segments):
    out = TRANSCRIPT_DIR / f"{ep['id']}.json"
    tmp = out.with_suffix(".tmp")
    tmp.write_text(json.dumps({"model": model, "segments": segments}, ensure_ascii=False))
    tmp.replace(out)


Transcriber.transcribe_mai = _transcribe_mai


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s worker %(levelname)s %(message)s")
    lock = open(DATA / "worker.lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        log.info("another worker is running")
        return
    # A job left mid-way by a killed worker goes back to the queue.
    with connect() as conn:
        conn.execute("UPDATE episodes SET status='queued' WHERE status IN ('downloading','transcribing')")

    tr = Transcriber()
    idle_since = time.monotonic()
    while True:
        ep = next_job()
        if ep is None:
            if time.monotonic() - idle_since > IDLE_EXIT_S:
                log.info("idle for %ss: exiting to free the GPU", IDLE_EXIT_S)
                return
            time.sleep(POLL_S)
            continue
        try:
            set_status(ep["id"], "downloading", progress=0)
            audio = download(ep)
            set_status(ep["id"], "transcribing", progress=0)
            t = time.monotonic()
            n = tr.transcribe(ep, audio)
            set_status(ep["id"], "done", progress=1)
            log.info("%s: %d segments in %.0fs", ep["title"], n, time.monotonic() - t)
        except Exception as e:
            log.exception("job failed: %s", ep["title"])
            set_status(ep["id"], "error", error=f"{type(e).__name__}: {e}")
        idle_since = time.monotonic()


if __name__ == "__main__":
    sys.exit(main())
