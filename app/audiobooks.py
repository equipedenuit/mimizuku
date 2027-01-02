"""Audiobooks: audio files sent from the phone or the computer, one library entry per book.

A book becomes a list of chapters, each an ordinary episode with its own audio file, so the player,
the transcription, Anki and the favorites work as for a podcast, and the first chapters can be read
while the others are transcribed. Chapters come from the files themselves (one file per chapter, or
the chapter marks of an .m4b). A long stretch without marks is cut about every 30 minutes, at the
longest silence around that point.
"""
import hashlib
import json
import re
import shutil
import subprocess
import time
import uuid
from pathlib import Path

from .db import AUDIO_DIR, DATA, connect

PREFIX = "audiobook:"          # feed_url of a book and audio_url of its chapters
UPLOAD_DIR = DATA / "uploads"  # files on their way in
COVER_DIR = DATA / "covers"
EXTENSIONS = {".m4b", ".m4a", ".mp3", ".aac", ".ogg", ".oga", ".opus", ".flac", ".wav", ".wma", ".mp4", ".mka"}
LONGEST = 60 * 60   # a chapter longer than this is cut in parts
PART = 30 * 60      # length aimed at
WINDOW = 5 * 60     # how far from it a silence is looked for
SHORTEST = 1.0      # chapter marks closer than this are ignored
STALE_S = 2 * 86400


def is_book(url):
    return (url or "").startswith(PREFIX)


def natural(name):
    """Sort key that puts "2.mp3" before "10.mp3"."""
    return [int(p) if p.isdigit() else p.lower() for p in re.split(r"(\d+)", name) if p]


# ---------- upload, in parts that can be sent again ----------

def new_upload():
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    for old in UPLOAD_DIR.iterdir():  # uploads that were never finished
        if time.time() - old.stat().st_mtime > STALE_S:
            shutil.rmtree(old, ignore_errors=True)
    uid = uuid.uuid4().hex
    (UPLOAD_DIR / uid).mkdir()
    return uid


def upload_dir(uid):
    if not re.fullmatch(r"[0-9a-f]{32}", uid) or not (UPLOAD_DIR / uid).is_dir():
        raise FileNotFoundError("This upload is no longer on the computer. Import the files again.")
    return UPLOAD_DIR / uid


def write_part(uid, index, offset, data):
    """Part of file `index`. Sent again after a lost answer, it takes the place of the first."""
    path = upload_dir(uid) / str(int(index))
    if shutil.disk_usage(path.parent).free < 2 * 1024 ** 3:
        raise OSError("The disk of the computer is almost full.")
    with open(path, "r+b" if path.exists() else "w+b") as f:
        if f.seek(0, 2) < offset:
            raise ValueError("The file did not arrive whole. Import it again.")
        f.truncate(offset)
        f.seek(offset)
        f.write(data)


# ---------- reading the files ----------

def _run(*args, timeout=3600):
    return subprocess.run(args, capture_output=True, text=True, errors="replace", timeout=timeout)


def probe(path):
    """{duration, codec, cover, tags, chapters: [(start, end, title)]} of an audio file."""
    r = _run("ffprobe", "-v", "error", "-show_format", "-show_streams", "-show_chapters", "-of", "json", str(path))
    info = json.loads(r.stdout or "{}")
    streams = info.get("streams") or []
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    duration = float((info.get("format") or {}).get("duration") or (audio or {}).get("duration") or 0)
    if not audio or duration <= 0:
        raise ValueError("it has no audio that can be read")
    if audio.get("codec_name") in (None, "unknown", "none"):
        raise ValueError("its audio is protected or unknown")
    tags = {k.lower(): v.strip() for k, v in ((info.get("format") or {}).get("tags") or {}).items() if v and v.strip()}
    chapters = [(float(c["start_time"]), float(c["end_time"]), ((c.get("tags") or {}).get("title") or "").strip())
                for c in info.get("chapters") or []]
    return {"duration": duration, "codec": audio["codec_name"], "tags": tags, "chapters": chapters,
            "cover": any(s.get("codec_type") == "video" for s in streams)}


def silences(path):
    r = _run("ffmpeg", "-nostdin", "-hide_banner", "-i", str(path), "-vn", "-ac", "1", "-ar", "8000",
             "-af", "silencedetect=noise=-35dB:d=0.5", "-f", "null", "-")
    starts = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", r.stderr)]
    ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", r.stderr)]
    return list(zip(starts, ends))


def cut_points(start, end, quiet):
    """Where to cut a long stretch: near every PART seconds, in the middle of the longest silence there."""
    cuts, at = [], start
    while end - at > PART + WINDOW:
        target = at + PART
        near = [(b - a, (a + b) / 2) for a, b in quiet if abs((a + b) / 2 - target) <= WINDOW and (a + b) / 2 < end - WINDOW]
        at = max(near)[1] if near else target
        cuts.append(at)
    return cuts


def plan(info, name, path):
    """The chapters of one file: [(start, title)], the first one at 0."""
    marks = []
    for s, e, title in sorted(info["chapters"]):
        if e - s >= SHORTEST and s < info["duration"] - SHORTEST:
            marks.append([0.0 if not marks else s, title])
    named = len(marks) > 1
    if not named:
        marks = [[0.0, name]]
    out, quiet = [], None
    for i, (s, title) in enumerate(marks):
        end = marks[i + 1][0] if i + 1 < len(marks) else info["duration"]
        title = title or f"Chapter {i + 1}"
        cuts = []
        if end - s > LONGEST:
            quiet = silences(path) if quiet is None else quiet
            cuts = cut_points(s, end, quiet)
        out.append((s, f"{title} (1)" if cuts else title))
        out += [(c, f"{title} ({n})") for n, c in enumerate(cuts, 2)]
    return out


def split(path, codec, starts, out_dir):
    """Cut a file at `starts` in one pass, without loss. MP3 and AAC are copied, the rest becomes AAC,
    which every phone plays. Returns the files, in order."""
    copy = codec in ("mp3", "aac")
    ext = ".mp3" if codec == "mp3" else ".m4a"
    cmd = ["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", str(path), "-map", "0:a:0", "-vn",
           "-map_metadata", "-1", "-map_chapters", "-1", *(["-c", "copy"] if copy else ["-c:a", "aac", "-b:a", "96k"])]
    if len(starts) > 1:
        cmd += ["-f", "segment", "-segment_times", ",".join(f"{s:.3f}" for s in starts[1:]), "-reset_timestamps", "1"]
        if ext == ".m4a":
            cmd += ["-segment_format", "mp4", "-segment_format_options", "movflags=+faststart"]
    elif ext == ".m4a":
        cmd += ["-movflags", "+faststart"]
    r = _run(*cmd, str(out_dir / (f"%05d{ext}" if len(starts) > 1 else f"00000{ext}")), timeout=4 * 3600)
    files = sorted(out_dir.glob(f"*{ext}"))
    if r.returncode or not files:
        raise ValueError((r.stderr.strip().splitlines() or ["it cannot be read"])[-1][:200])
    return files


def extract_cover(path, dest):
    _run("ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", str(path), "-map", "0:v:0", "-frames:v", "1",
         "-vf", "scale='min(800,iw)':-2", "-update", "1", str(dest), timeout=60)
    if dest.exists() and not dest.stat().st_size:
        dest.unlink()


# ---------- import ----------

def book_title(names, tag=""):
    """From the album tag, otherwise from the file name, or from what the names have in common."""
    if tag:
        return tag
    stems = [Path(n).stem.strip() for n in names]
    if len(stems) == 1:
        return stems[0] or "Audiobook"
    common = stems[0]
    for s in stems[1:]:
        while not s.startswith(common):
            common = common[:-1]
    return re.sub(r"[\s_\-–#(\[第0-9]+$", "", common) or "Audiobook"


def create(uid, names, title="", say=lambda text: None):
    """Make a book of the uploaded files. `names[i]` is the name of file i. Returns the podcast id."""
    src = upload_dir(uid)
    made = []
    book = uuid.uuid4().hex[:16]
    feed = PREFIX + book
    order = sorted(range(len(names)), key=lambda i: natural(names[i]))
    try:
        infos = {}
        for i in order:
            try:
                infos[i] = probe(src / str(i))
            except ValueError as e:
                raise ValueError(f"{names[i]} cannot be imported: {e}.")
        chapters = []  # (title, file, duration)
        for n, i in enumerate(order, 1):
            say(f"Reading the chapters, file {n} of {len(order)}" if len(order) > 1 else "Reading the chapters")
            tags = infos[i]["tags"]
            name = (tags.get("title") if len(order) > 1 else "") or Path(names[i]).stem
            marks = plan(infos[i], name, src / str(i))
            out = src / f"out{i}"
            out.mkdir(exist_ok=True)
            try:
                files = split(src / str(i), infos[i]["codec"], [s for s, _ in marks], out)
            except ValueError as e:
                raise ValueError(f"{names[i]} cannot be imported: {e}.")
            for (_, chapter), file in zip(marks, files):
                chapters.append((chapter, file, probe(file)["duration"]))
            if infos[i]["cover"] and not (src / "cover.jpg").exists():
                extract_cover(src / str(i), src / "cover.jpg")
            (src / str(i)).unlink()  # only its chapters are needed now
        # Files that all carry the title of the book say nothing: they are numbered instead.
        if len(chapters) > 1 and len({c[0] for c in chapters}) == 1:
            chapters = [(f"Chapter {n}", f, d) for n, (_, f, d) in enumerate(chapters, 1)]
        tags = infos[order[0]]["tags"]
        title = title.strip() or book_title([names[i] for i in order], tags.get("album", ""))
        if len(chapters) == 1:
            chapters = [(title, *chapters[0][1:])]
        author = tags.get("album_artist") or tags.get("artist") or tags.get("composer") or ""
        now = time.time()
        rows = []
        for n, (chapter, file, duration) in enumerate(chapters):
            eid = hashlib.sha1(f"{feed}\n{n}".encode()).hexdigest()[:16]
            dest = AUDIO_DIR / f"{eid}{file.suffix}"
            shutil.move(file, dest)
            made.append(dest)
            # Lists are sorted by date, newest first: the first chapter is the newest.
            rows.append((eid, str(n), chapter, now - n, duration, f"{feed}/{n}"))
        image = None
        cover = COVER_DIR / f"{book}.jpg"
        if src.joinpath("cover.jpg").exists():
            COVER_DIR.mkdir(parents=True, exist_ok=True)
            shutil.move(src / "cover.jpg", cover)
            made.append(cover)
            image = f"/api/covers/{book}"
        with connect() as conn:
            pid = conn.execute("INSERT INTO podcasts(feed_url, title, author, image, description, refreshed_at) "
                               "VALUES (?,?,?,?,'',?)", (feed, title, author, image, now)).lastrowid
            conn.executemany("INSERT INTO episodes(id, podcast_id, guid, title, pub_date, duration, audio_url) "
                             "VALUES (?,?,?,?,?,?,?)", [(r[0], pid, *r[1:]) for r in rows])
        return pid
    except BaseException:
        for f in made:
            f.unlink(missing_ok=True)
        raise
    finally:
        shutil.rmtree(src, ignore_errors=True)


def cover_path(book):
    return COVER_DIR / f"{book}.jpg" if re.fullmatch(r"[0-9a-f]{16}", book) else None


def delete_cover(feed_url):
    path = cover_path(feed_url.removeprefix(PREFIX)) if is_book(feed_url) else None
    if path:
        path.unlink(missing_ok=True)
