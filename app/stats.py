"""Immersion tracker (like Mikan): listening/watching time per day, dictionary lookups and Anki
cards made in Mimizuku. Days are the computer's local days; weeks start on Monday."""
import datetime as dt
import time

from .db import connect

STREAK_MIN_S = 60  # a day counts toward the streak with at least one minute of immersion


def today():
    return dt.date.today().isoformat()


def add_listening(episode_id, seconds):
    seconds = max(0.0, min(float(seconds), 120.0))  # one report covers at most two minutes
    if not seconds:
        return
    with connect() as conn:
        conn.execute("INSERT INTO activity(day, episode_id, seconds) VALUES (?,?,?) "
                     "ON CONFLICT(day, episode_id) DO UPDATE SET seconds = seconds + excluded.seconds",
                     (today(), episode_id, seconds))


def add_lookup(word):
    if word:
        with connect() as conn:
            conn.execute("INSERT INTO lookups(ts, day, word) VALUES (?,?,?)", (time.time(), today(), word))


BUCKETS = {"day": 14, "week": 12, "month": 12, "year": 5}  # how many periods each tab shows
HEATMAP_WEEKS = 26  # columns of the activity heatmap


def _bucket_start(day, kind):
    if kind == "day":
        return day
    if kind == "week":
        return day - dt.timedelta(days=day.weekday())
    if kind == "month":
        return day.replace(day=1)
    return day.replace(month=1, day=1)


def _previous(start, kind):
    if kind == "day":
        return start - dt.timedelta(days=1)
    if kind == "week":
        return start - dt.timedelta(days=7)
    if kind == "month":
        return (start - dt.timedelta(days=1)).replace(day=1)
    return start.replace(year=start.year - 1)


def summary():
    """Per tab (day/week/month/year): the last periods with time, video time, lookups, distinct
    words and cards; plus the streak and the cumulative immersion time per day."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT a.day, SUM(a.seconds) AS s, "
            "SUM(CASE WHEN p.feed_url LIKE 'youtube:%' THEN a.seconds ELSE 0 END) AS video "
            "FROM activity a LEFT JOIN episodes e ON e.id = a.episode_id LEFT JOIN podcasts p ON p.id = e.podcast_id "
            "GROUP BY a.day").fetchall()
        lookups = conn.execute("SELECT day, word FROM lookups").fetchall()
        # Time watched on YouTube in the browser, from the Mikan extension (if installed).
        try:
            from . import mikan
            mikan_days = mikan.daily_seconds()
        except Exception:
            mikan_days = {}
        days = {r["day"]: [r["s"] or 0, r["video"] or 0, 0.0] for r in rows}
        for d, sec in mikan_days.items():
            days.setdefault(d, [0.0, 0.0, 0.0])
            days[d][0] += sec
            days[d][2] += sec
        cards = [dt.date.fromtimestamp(r["created_at"]) for r in
                 conn.execute("SELECT created_at FROM anki_queue WHERE status != 'error'")]
        top_rows = lambda since: [dict(r) for r in conn.execute(
            "SELECT e.id, e.title, p.title AS show, SUM(a.seconds) AS s FROM activity a "
            "JOIN episodes e ON e.id = a.episode_id JOIN podcasts p ON p.id = e.podcast_id "
            "WHERE a.day >= ? GROUP BY e.id ORDER BY s DESC LIMIT 5", (since,))]
        d0 = dt.date.today()
        tabs = {}
        for kind, n in BUCKETS.items():
            starts = [_bucket_start(d0, kind)]
            for _ in range(n - 1):
                starts.insert(0, _previous(starts[0], kind))
            index = {st: {"start": st.isoformat(), "seconds": 0.0, "video": 0.0, "mikan": 0.0, "lookups": 0, "words": set(), "cards": 0}
                     for st in starts}
            for d, (sec, video, mk) in days.items():
                b = index.get(_bucket_start(dt.date.fromisoformat(d), kind))
                if b:
                    b["seconds"] += sec
                    b["video"] += video
                    b["mikan"] += mk
            for r in lookups:
                b = index.get(_bucket_start(dt.date.fromisoformat(r["day"]), kind))
                if b:
                    b["lookups"] += 1
                    b["words"].add(r["word"])
            for c in cards:
                b = index.get(_bucket_start(c, kind))
                if b:
                    b["cards"] += 1
            periods = [{**b, "words": len(b["words"])} for b in index.values()]
            tabs[kind] = {"periods": periods, "top": top_rows(periods[-1]["start"])}
    per_day = {d: v[0] for d, v in days.items()}
    streak, day = 0, d0
    if per_day.get(day.isoformat(), 0) < STREAK_MIN_S:
        day -= dt.timedelta(days=1)  # today not started yet: the streak still counts up to yesterday
    while per_day.get(day.isoformat(), 0) >= STREAK_MIN_S:
        streak += 1
        day -= dt.timedelta(days=1)
    total = sum(per_day.values())
    # Averages over the time since tracking started (like Mikan), counting days without immersion.
    first = dt.date.fromisoformat(min(per_day)) if per_day else d0
    days_tracked = (d0 - first).days + 1
    months_tracked = (d0.year - first.year) * 12 + d0.month - first.month + 1
    # Activity heatmap: the last 26 weeks, Monday to Sunday columns, ending with the current week.
    start = _bucket_start(d0, "week") - dt.timedelta(weeks=HEATMAP_WEEKS - 1)
    heatmap = [{"day": (start + dt.timedelta(days=i)).isoformat(),
                "seconds": per_day.get((start + dt.timedelta(days=i)).isoformat(), 0)}
               for i in range((d0 - start).days + 1)]
    return {"tabs": tabs, "streak": streak, "total": total, "heatmap": heatmap, "mikan": bool(mikan_days),
            "avg_day": total / days_tracked, "avg_month": total / months_tracked, "since": first.isoformat()}
