"""Browse YouTube from Mimizuku: search videos, playlists and channels, and list a channel's
playlists and videos, so they can be added with one tap. Uses yt-dlp's flat extraction (no
download, under a second per page) and marks what is already in the library."""
import threading
import time
import urllib.parse

from .db import connect
from .feeds import CHANNEL_PREFIX, PLAYLIST_PREFIX, YDL_OPTS

SEARCH_FILTER = {"videos": "EgIQAQ%3D%3D", "playlists": "EgIQAw%3D%3D", "channels": "EgIQAg%3D%3D"}
PAGE = 30
CACHE_S = 600
_cache, _lock = {}, threading.Lock()


def _extract(url):
    with _lock:
        hit = _cache.get(url)
        if hit and time.time() - hit[0] < CACHE_S:
            return hit[1]
    import yt_dlp
    with yt_dlp.YoutubeDL({**YDL_OPTS, "extract_flat": True, "playlistend": PAGE}) as ydl:
        info = ydl.extract_info(url, download=False)
    with _lock:
        _cache[url] = (time.time(), info)
    return info


def _thumb(e):
    thumbs = [t for t in (e.get("thumbnails") or []) if t.get("url")]
    url = thumbs[-1]["url"] if thumbs else ""
    return "https:" + url if url.startswith("//") else url


def _item(e, channel_title=None):
    kind = "video" if e.get("ie_key") == "Youtube" else ("channel" if (e.get("id") or "").startswith("UC") else "playlist")
    return {
        "kind": kind, "id": e.get("id"), "title": e.get("title") or "",
        "channel": channel_title or e.get("channel") or e.get("uploader") or "",
        "channel_id": e.get("channel_id") or (e.get("id") if kind == "channel" else ""),
        "duration": e.get("duration"), "views": e.get("view_count"),
        "thumb": _thumb(e) or (f"https://i.ytimg.com/vi/{e.get('id')}/hqdefault.jpg" if kind == "video" else ""),
        "url": e.get("url") or "",
    }


def _mark_added(items):
    with connect() as conn:
        videos = {r["guid"] for r in conn.execute(
            "SELECT e.guid FROM episodes e JOIN podcasts p ON p.id = e.podcast_id WHERE p.feed_url LIKE 'youtube:%' AND e.deleted = 0")}
        lists = {r["feed_url"][len(PLAYLIST_PREFIX):] for r in conn.execute(
            "SELECT feed_url FROM podcasts WHERE feed_url LIKE ?", (PLAYLIST_PREFIX + "%",))}
        channels = {r["feed_url"][len(CHANNEL_PREFIX):] for r in conn.execute(
            "SELECT feed_url FROM podcasts WHERE feed_url LIKE ?", (CHANNEL_PREFIX + "%",))}
    for it in items:
        it["added"] = ((it["kind"] == "video" and it["id"] in videos) or (it["kind"] == "playlist" and it["id"] in lists)
                       or (it["kind"] == "channel" and it["id"] in channels))
    return items


def search(query, kind):
    if kind not in SEARCH_FILTER:
        raise ValueError("The search kind must be videos, playlists, or channels.")
    url = f"https://www.youtube.com/results?search_query={urllib.parse.quote(query)}&sp={SEARCH_FILTER[kind]}"
    info = _extract(url)
    return _mark_added([_item(e) for e in (info.get("entries") or []) if e and e.get("id")])


def channel(channel_id, tab):
    if tab not in ("playlists", "videos"):
        raise ValueError("The channel tab must be playlists or videos.")
    info = _extract(f"https://www.youtube.com/channel/{channel_id}/{tab}")
    title = info.get("channel") or info.get("uploader") or info.get("title") or ""
    # Inside a channel page, yt-dlp's per-entry "channel" is not the channel's name: use the page's.
    items = [_item(e, title) for e in (info.get("entries") or []) if e and e.get("id")]
    with connect() as conn:
        added = conn.execute("SELECT 1 FROM podcasts WHERE feed_url=?", (CHANNEL_PREFIX + channel_id,)).fetchone() is not None
    return {"title": title, "thumb": _thumb(info), "items": _mark_added(items), "added": added}
