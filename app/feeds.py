"""Podcast feeds: resolve Spotify / Apple Podcasts / RSS links, parse RSS, store episodes."""
import email.utils
import hashlib
import html
import json
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

from .db import connect

UA = "podcast-reader/1.0"
ITUNES = "{http://www.itunes.com/dtds/podcast-1.0.dtd}"


def _get(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def resolve_feed_url(link):
    """Turn a podcast link into an RSS feed URL."""
    link = link.strip()
    if "podcasts.apple.com" in link:
        m = re.search(r"/id(\d+)", link)
        if not m:
            raise ValueError("this Apple Podcasts link has no podcast ID")
        res = json.loads(_get(f"https://itunes.apple.com/lookup?id={m.group(1)}"))["results"]
        if not res or not res[0].get("feedUrl"):
            raise ValueError("no RSS feed found for this Apple podcast")
        return res[0]["feedUrl"]
    if "open.spotify.com" in link:
        # Spotify exposes no RSS: find the same show by title in Apple's directory.
        page = _get(link).decode("utf-8", "replace")
        m = re.search(r'<meta[^>]+property="og:title"[^>]+content="([^"]*)"', page)
        if not m:
            raise ValueError("podcast title not found on Spotify")
        title = html.unescape(m.group(1)).strip()
        q = urllib.parse.quote(title)
        for r in json.loads(_get(f"https://itunes.apple.com/search?media=podcast&term={q}"))["results"]:
            if r.get("feedUrl") and r["collectionName"].strip() == title:
                return r["feedUrl"]
        raise ValueError(f"\"{title}\" seems to be a Spotify exclusive (no public RSS feed)")
    return link  # assume RSS


def _text(el, tag):
    v = el.findtext(tag)
    return v.strip() if v else None


def _duration(value):
    if not value:
        return None
    try:
        parts = [float(p) for p in value.strip().split(":")]
    except ValueError:
        return None
    total = 0.0
    for p in parts:
        total = total * 60 + p
    return total


def _date(value):
    try:
        return email.utils.parsedate_to_datetime(value).timestamp()
    except (TypeError, ValueError):
        return None


def refresh(feed_url):
    """Fetch the feed, upsert the podcast and its episodes. Returns the podcast id."""
    root = ET.fromstring(_get(feed_url))
    ch = root.find("channel")
    if ch is None:
        raise ValueError("this link is not a podcast RSS feed")
    image = ch.find(f"{ITUNES}image")
    image = image.get("href") if image is not None else ch.findtext("image/url")
    with connect() as conn:
        conn.execute(
            "INSERT INTO podcasts(feed_url, title, author, image, description, refreshed_at) VALUES (?,?,?,?,?,?) "
            "ON CONFLICT(feed_url) DO UPDATE SET title=excluded.title, author=excluded.author, "
            "image=excluded.image, description=excluded.description, refreshed_at=excluded.refreshed_at",
            (feed_url, _text(ch, "title"), _text(ch, f"{ITUNES}author"), image,
             _text(ch, "description"), time.time()))
        pid = conn.execute("SELECT id FROM podcasts WHERE feed_url=?", (feed_url,)).fetchone()["id"]
        for item in ch.findall("item"):
            enc = item.find("enclosure")
            if enc is None or not enc.get("url"):
                continue
            guid = _text(item, "guid") or enc.get("url")
            eid = hashlib.sha1(f"{feed_url}\n{guid}".encode()).hexdigest()[:16]
            ep_img = item.find(f"{ITUNES}image")
            conn.execute(
                "INSERT INTO episodes(id, podcast_id, guid, title, description, image, pub_date, duration, audio_url) "
                "VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title, "
                "description=excluded.description, image=excluded.image, pub_date=excluded.pub_date, "
                "duration=excluded.duration, audio_url=excluded.audio_url",
                (eid, pid, guid, _text(item, "title"), _text(item, "description"),
                 ep_img.get("href") if ep_img is not None else None,
                 _date(_text(item, "pubDate")), _duration(_text(item, f"{ITUNES}duration")), enc.get("url")))
    return pid


YOUTUBE_FEED = "youtube:videos"  # pseudo-feed holding the YouTube videos added one by one
_YT_ID = re.compile(r"(?:youtube\.com/(?:watch\?(?:.*&)?v=|shorts/|live/|embed/)|youtu\.be/)([\w-]{11})")


def youtube_id(link):
    m = _YT_ID.search(link.strip())
    return m.group(1) if m else None


def youtube_url(vid):
    return f"https://www.youtube.com/watch?v={vid}"


def is_youtube(url):
    return url.startswith("https://www.youtube.com/watch?v=")


def add_youtube_video(link):
    """Add one YouTube video to the "YouTube" list. Returns (podcast id, episode id)."""
    import yt_dlp  # imported lazily: only needed for YouTube links

    vid = youtube_id(link)
    if not vid:
        raise ValueError("this YouTube link has no video ID")
    with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True, "noplaylist": True}) as ydl:
        info = ydl.extract_info(youtube_url(vid), download=False, process=False)
    upload = info.get("upload_date")  # YYYYMMDD
    pub = time.mktime(time.strptime(upload, "%Y%m%d")) if upload else time.time()
    thumb = info.get("thumbnail") or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
    eid = hashlib.sha1(f"{YOUTUBE_FEED}\n{vid}".encode()).hexdigest()[:16]
    with connect() as conn:
        conn.execute(
            "INSERT INTO podcasts(feed_url, title, author, image, description, refreshed_at) VALUES (?,?,?,?,?,?) "
            "ON CONFLICT(feed_url) DO UPDATE SET image=excluded.image, refreshed_at=excluded.refreshed_at",
            (YOUTUBE_FEED, "YouTube", "Videos you added", thumb, "", time.time()))
        pid = conn.execute("SELECT id FROM podcasts WHERE feed_url=?", (YOUTUBE_FEED,)).fetchone()["id"]
        conn.execute(
            "INSERT INTO episodes(id, podcast_id, guid, title, description, image, pub_date, duration, audio_url, "
            "status, queued_at) VALUES (?,?,?,?,?,?,?,?,?,'queued',?) ON CONFLICT(id) DO NOTHING",
            (eid, pid, vid, info.get("title") or vid,
             f"{info.get('channel') or info.get('uploader') or ''}\n\n{info.get('description') or ''}".strip(),
             thumb, pub, info.get("duration"), youtube_url(vid), time.time()))
    return pid, eid


def refresh_all(log=print):
    with connect() as conn:
        urls = [r["feed_url"] for r in conn.execute("SELECT feed_url FROM podcasts") if r["feed_url"] != YOUTUBE_FEED]
    for url in urls:
        try:
            refresh(url)
        except Exception as e:  # one broken feed must not stop the others
            log(f"refresh failed for {url}: {e}")
