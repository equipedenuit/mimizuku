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


def summary():
    d0 = dt.date.today()
    week0 = (d0 - dt.timedelta(days=d0.weekday())).isoformat()
    month0 = d0.replace(day=1).isoformat()
    days30 = [(d0 - dt.timedelta(days=i)).isoformat() for i in range(29, -1, -1)]
    with connect() as conn:
        rows = conn.execute(
            "SELECT a.day, SUM(a.seconds) AS s, "
            "SUM(CASE WHEN p.feed_url LIKE 'youtube:%' THEN a.seconds ELSE 0 END) AS video "
            "FROM activity a LEFT JOIN episodes e ON e.id = a.episode_id LEFT JOIN podcasts p ON p.id = e.podcast_id "
            "GROUP BY a.day").fetchall()
        per_day = {r["day"]: (r["s"] or 0, r["video"] or 0) for r in rows}
        lk = lambda where, *a: conn.execute(f"SELECT COUNT(*) AS n, COUNT(DISTINCT word) AS u FROM lookups {where}", a).fetchone()
        lookups = {k: dict(lk(*q)) for k, q in {"today": ("WHERE day=?", today()), "week": ("WHERE day>=?", week0),
                                                "month": ("WHERE day>=?", month0), "total": ("",)}.items()}
        card_days = [dt.date.fromtimestamp(r["created_at"]).isoformat() for r in
                     conn.execute("SELECT created_at FROM anki_queue WHERE status != 'error'")]
        top = conn.execute(
            "SELECT e.id, e.title, p.title AS show, SUM(a.seconds) AS s FROM activity a "
            "JOIN episodes e ON e.id = a.episode_id JOIN podcasts p ON p.id = e.podcast_id "
            "WHERE a.day >= ? GROUP BY e.id ORDER BY s DESC LIMIT 5", (week0,)).fetchall()
    total = lambda pred: sum(v[0] for d, v in per_day.items() if pred(d))
    video = lambda pred: sum(v[1] for d, v in per_day.items() if pred(d))
    periods = {"today": lambda d: d == today(), "week": lambda d: d >= week0, "month": lambda d: d >= month0, "total": lambda d: True}
    streak, day = 0, d0
    if per_day.get(day.isoformat(), (0,))[0] < STREAK_MIN_S:
        day -= dt.timedelta(days=1)  # today not started yet: the streak still counts up to yesterday
    while per_day.get(day.isoformat(), (0,))[0] >= STREAK_MIN_S:
        streak += 1
        day -= dt.timedelta(days=1)
    cards = {"today": sum(d == today() for d in card_days), "week": sum(d >= week0 for d in card_days),
             "month": sum(d >= month0 for d in card_days), "total": len(card_days)}
    return {
        "time": {k: total(p) for k, p in periods.items()},
        "video_time": {k: video(p) for k, p in periods.items()},
        "streak": streak,
        "days": [{"day": d, "seconds": per_day.get(d, (0, 0))[0], "video": per_day.get(d, (0, 0))[1]} for d in days30],
        "lookups": lookups, "cards": cards,
        "top_week": [dict(r) for r in top],
    }
