"""Translate one transcript line on demand, through OpenRouter (the same key as MAI-Transcribe).

The neighbouring lines are sent as context so that implied subjects, references and tone come out
right, but only the requested line is translated. Translations are cached in the database.
"""
import json
import urllib.error
import urllib.request

from . import db
from .db import TRANSCRIPT_DIR, connect

API = "https://openrouter.ai/api/v1/chat/completions"
CONTEXT_BEFORE, CONTEXT_AFTER = 3, 2

PROMPT = """You translate Japanese transcripts of podcasts and videos for a language learner.
Translate ONLY the line marked >>> into {lang}. The other lines are context: use them to resolve
omitted subjects, references and tone, but do not translate them.
Keep the register (casual stays casual), keep names as they are, and stay close to the meaning
so the learner can match it with the Japanese. Reply with the translation only."""


def translate_line(episode_id, index):
    s = db.get_settings()
    lang, model, key = s["translation_language"], s["translation_model"], s["openrouter_key"]
    with connect() as conn:
        row = conn.execute("SELECT text FROM translations WHERE episode_id=? AND seg_index=? AND lang=?",
                           (episode_id, index, lang)).fetchone()
    if row:
        return row["text"]
    if not key:
        raise RuntimeError("Translation needs an OpenRouter API key (Settings → Transcription)")
    segments = json.loads((TRANSCRIPT_DIR / f"{episode_id}.json").read_text())["segments"]
    if not 0 <= index < len(segments):
        raise ValueError("no such line")
    lines = []
    for i in range(max(0, index - CONTEXT_BEFORE), min(len(segments), index + CONTEXT_AFTER + 1)):
        lines.append((">>> " if i == index else "    ") + segments[i]["text"])
    body = {"model": model, "temperature": 0.2, "max_tokens": 400, "messages": [
        {"role": "system", "content": PROMPT.format(lang=lang)},
        {"role": "user", "content": "\n".join(lines) + f"\n\nTranslate the >>> line into {lang} (reply in {lang} only):"}]}
    req = urllib.request.Request(API, json.dumps(body).encode(),
                                 {"Content-Type": "application/json", "Authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            res = json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"OpenRouter error {e.code}: {e.read()[:200].decode(errors='replace')}") from e
    text = (res["choices"][0]["message"]["content"] or "").strip()
    if not text:
        raise RuntimeError("the model returned an empty translation")
    with connect() as conn:
        conn.execute("INSERT OR REPLACE INTO translations(episode_id, seg_index, lang, text) VALUES (?,?,?,?)",
                     (episode_id, index, lang, text))
    return text
