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

PROMPT = """You translate one line of a Japanese podcast or video transcript for a language learner.
You get the surrounding lines as context, then the line to translate. Use the context only to
resolve omitted subjects, references and tone. Translate the target line and nothing else, into {lang}.
Keep the register (casual stays casual), keep names as they are, and stay close to the meaning
so the learner can match it with the Japanese. Reply with the translation of the target line only."""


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
    def block(lo, hi):
        return "\n".join(segments[i]["text"] for i in range(max(0, lo), min(len(segments), hi))) or "(none)"
    user = (f"Context before:\n{block(index - CONTEXT_BEFORE, index)}\n\n"
            f"Context after:\n{block(index + 1, index + 1 + CONTEXT_AFTER)}\n\n"
            f"Target line:\n{segments[index]['text']}\n\nTranslate only the target line into {lang}.")
    # Reasoning off: thinking tokens count against max_tokens and used to cut the answer short.
    body = {"model": model, "temperature": 0.2, "max_tokens": 400, "reasoning": {"enabled": False}, "messages": [
        {"role": "system", "content": PROMPT.format(lang=lang)},
        {"role": "user", "content": user}]}
    req = urllib.request.Request(API, json.dumps(body).encode(),
                                 {"Content-Type": "application/json", "Authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            res = json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"OpenRouter error {e.code}: {e.read()[:200].decode(errors='replace')}") from e
    choice = res["choices"][0]
    text = (choice["message"]["content"] or "").strip()
    if not text:
        raise RuntimeError("the model returned an empty translation")
    if choice.get("finish_reason") == "length":  # cut off: don't cache half a sentence
        raise RuntimeError("the translation was cut off, try again")
    with connect() as conn:
        conn.execute("INSERT OR REPLACE INTO translations(episode_id, seg_index, lang, text) VALUES (?,?,?,?)",
                     (episode_id, index, lang, text))
    return text
