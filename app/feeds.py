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
            raise ValueError("This Apple Podcasts link has no podcast ID.")
        res = json.loads(_get(f"https://itunes.apple.com/lookup?id={m.group(1)}"))["results"]
        if not res or not res[0].get("feedUrl"):
            raise ValueError("No public feed was found for this Apple podcast.")
        return res[0]["feedUrl"]
    if "open.spotify.com" in link:
        # Spotify exposes no RSS: find the same show by title in Apple's directory.
        page = _get(link).decode("utf-8", "replace")
        m = re.search(r'<meta[^>]+property="og:title"[^>]+content="([^"]*)"', page)
        if not m:
            raise ValueError("The podcast title was not found on Spotify.")
        title = html.unescape(m.group(1)).strip()
        q = urllib.parse.quote(title)
        for r in json.loads(_get(f"https://itunes.apple.com/search?media=podcast&term={q}"))["results"]:
            if r.get("feedUrl") and r["collectionName"].strip() == title:
                return r["feedUrl"]
        raise ValueError(f"“{title}” seems to be a Spotify exclusive, without a public feed.")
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
    if feed_url.startswith(PLAYLIST_PREFIX):
        return add_youtube_playlist(feed_url[len(PLAYLIST_PREFIX):])
    if feed_url.startswith(CHANNEL_PREFIX):
        return add_youtube_channel(feed_url[len(CHANNEL_PREFIX):])
    root = ET.fromstring(_get(feed_url))
    ch = root.find("channel")
    if ch is None:
        raise ValueError("This link is not a podcast feed.")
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


# Original-language titles: without this, YouTube may send titles auto-translated to English.
YDL_OPTS = {"quiet": True, "no_warnings": True, "extractor_args": {"youtube": {"lang": ["ja"]}}}
PLAYLIST_PREFIX = "youtube:playlist:"
CHANNEL_PREFIX = "youtube:channel:"
_YT_CHANNEL = re.compile(r"youtube\.com/(@[^/?#&]+|channel/UC[\w-]+|c/[^/?#&]+|user/[^/?#&]+)")
PLAYLIST_MAX = 500  # videos read from one playlist
_YT_LIST = re.compile(r"[?&]list=([\w-]+)")


def youtube_playlist_id(link):
    """Playlist ID of a playlist page link (youtube.com/playlist?list=…). A video link that also
    carries list= is treated as that single video."""
    link = link.strip()
    m = _YT_LIST.search(link)
    return m.group(1) if m and "/playlist" in link else None


def youtube_channel_path(link):
    """Path of a channel page link (youtube.com/@name, /channel/UC…, /c/…, /user/…), or None."""
    link = link.strip()
    if youtube_id(link) or youtube_playlist_id(link):
        return None
    m = _YT_CHANNEL.search(link)
    return m.group(1) if m else None


def _youtube_list(conn, feed_url, title, author, image):
    conn.execute(
        "INSERT INTO podcasts(feed_url, title, author, image, description, refreshed_at) VALUES (?,?,?,?,?,?) "
        "ON CONFLICT(feed_url) DO UPDATE SET title=excluded.title, author=excluded.author, image=excluded.image, "
        "refreshed_at=excluded.refreshed_at", (feed_url, title, author, image, "", time.time()))
    return conn.execute("SELECT id FROM podcasts WHERE feed_url=?", (feed_url,)).fetchone()["id"]


def _add_video_row(conn, pid, feed_url, vid, title, description, thumb, pub, duration, channel=None):
    """Add a video as an episode, not transcribed yet (Transcribe downloads it). Returns its id."""
    eid = hashlib.sha1(f"{feed_url}\n{vid}".encode()).hexdigest()[:16]
    conn.execute(
        "INSERT INTO episodes(id, podcast_id, guid, title, description, image, pub_date, duration, audio_url, channel) "
        "VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
        (eid, pid, vid, title or vid, description, thumb, pub, duration, youtube_url(vid), channel or None))
    return eid


def add_youtube_video(link):
    """Add one YouTube video to the "YouTube" list. Returns (podcast id, episode id)."""
    import yt_dlp  # imported lazily: only needed for YouTube links

    vid = youtube_id(link)
    if not vid:
        raise ValueError("This YouTube link has no video ID.")
    with yt_dlp.YoutubeDL({**YDL_OPTS, "noplaylist": True}) as ydl:
        info = ydl.extract_info(youtube_url(vid), download=False, process=False)
    upload = info.get("upload_date")  # YYYYMMDD
    pub = time.mktime(time.strptime(upload, "%Y%m%d")) if upload else time.time()
    thumb = info.get("thumbnail") or f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
    with connect() as conn:
        pid = _youtube_list(conn, YOUTUBE_FEED, "YouTube", "Added videos", thumb)
        eid = _add_video_row(conn, pid, YOUTUBE_FEED, vid, info.get("title"),
                             f"{info.get('channel') or info.get('uploader') or ''}\n\n{info.get('description') or ''}".strip(),
                             thumb, pub, info.get("duration"), info.get("channel") or info.get("uploader"))
    return pid, eid


def add_youtube_playlist(list_id):
    """Add (or refresh) a YouTube playlist as its own list, in the playlist's order. Returns its id."""
    import yt_dlp

    url = f"https://www.youtube.com/playlist?list={list_id}"
    with yt_dlp.YoutubeDL({**YDL_OPTS, "extract_flat": "in_playlist", "playlistend": PLAYLIST_MAX}) as ydl:
        info = ydl.extract_info(url, download=False)
    entries = [e for e in (info.get("entries") or []) if e and e.get("id")]
    if not entries:
        raise ValueError("This playlist is empty or private.")
    thumbs = info.get("thumbnails") or []
    image = thumbs[-1]["url"] if thumbs else f"https://i.ytimg.com/vi/{entries[0]['id']}/hqdefault.jpg"
    feed_url = PLAYLIST_PREFIX + list_id
    # Flat playlist entries have no dates: the list is shown in the playlist's own order.
    base = time.time()
    with connect() as conn:
        pid = _youtube_list(conn, feed_url, info.get("title") or "YouTube playlist",
                            info.get("channel") or info.get("uploader") or "", image)
        for i, e in enumerate(entries):
            _add_video_row(conn, pid, feed_url, e["id"], e.get("title"), e.get("channel") or "",
                           f"https://i.ytimg.com/vi/{e['id']}/hqdefault.jpg", base - i, e.get("duration"), e.get("channel"))
    return pid


def add_youtube_channel(ref):
    """Add (or refresh) a whole YouTube channel as its own list, newest video first. `ref` is a
    channel ID (UC…) or a channel page path (@name, c/name…). Returns its id."""
    import yt_dlp

    path = f"channel/{ref}" if ref.startswith("UC") else ref
    with yt_dlp.YoutubeDL({**YDL_OPTS, "extract_flat": "in_playlist", "playlistend": PLAYLIST_MAX}) as ydl:
        info = ydl.extract_info(f"https://www.youtube.com/{path}/videos", download=False)
    entries = [e for e in (info.get("entries") or []) if e and e.get("id")]
    channel_id = info.get("channel_id") or info.get("id")
    if not entries or not channel_id:
        raise ValueError("This channel has no videos.")
    name = info.get("channel") or info.get("uploader") or "YouTube channel"
    thumbs = {t.get("id"): t["url"] for t in info.get("thumbnails") or [] if t.get("url")}
    image = thumbs.get("avatar_uncropped") or f"https://i.ytimg.com/vi/{entries[0]['id']}/hqdefault.jpg"
    feed_url = CHANNEL_PREFIX + channel_id
    # Flat channel entries have no dates either: newest first, and videos already listed keep
    # their place, so new uploads come out on top after a refresh.
    base = time.time()
    with connect() as conn:
        pid = _youtube_list(conn, feed_url, name, "YouTube channel", image)
        for i, e in enumerate(entries):
            _add_video_row(conn, pid, feed_url, e["id"], e.get("title"), name,
                           f"https://i.ytimg.com/vi/{e['id']}/hqdefault.jpg", base - i, e.get("duration"), name)
    return pid


def refresh_all(log=print):
    with connect() as conn:
        urls = [r["feed_url"] for r in conn.execute("SELECT feed_url FROM podcasts")
                if r["feed_url"] != YOUTUBE_FEED and not r["feed_url"].startswith("audiobook:")]
    for url in urls:
        try:
            refresh(url)
        except Exception as e:  # one broken feed must not stop the others
            log(f"refresh failed for {url}: {e}")


def search_podcasts(query, limit=30):
    """Podcasts matching `query` in the Apple Podcasts directory (Japanese store), with their RSS feed."""
    if not query:
        return []
    q = urllib.parse.urlencode({"term": query, "media": "podcast", "country": "JP", "limit": limit})
    with urllib.request.urlopen(f"https://itunes.apple.com/search?{q}", timeout=15) as r:
        results = json.loads(r.read()).get("results", [])
    with connect() as conn:
        added = {row["feed_url"] for row in conn.execute("SELECT feed_url FROM podcasts")}
    return [{"kind": "podcast", "title": p.get("collectionName") or "", "channel": p.get("artistName") or "",
             "thumb": p.get("artworkUrl600") or p.get("artworkUrl100") or "", "url": p["feedUrl"],
             "episodes": p.get("trackCount") or 0, "genre": p.get("primaryGenreName") or "",
             "added": p["feedUrl"] in added}
            for p in results if p.get("feedUrl")]
