"""Translate or break down one transcript line on demand, through OpenRouter (the same key as
MAI-Transcribe).

The neighbouring lines are sent as context so that implied subjects, references and tone come out
right, but only the requested line is translated. Translations are cached in the database.
"""
import json
import re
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

BREAKDOWN_PROMPT = """You explain one line of a Japanese podcast or video transcript to a language learner,
in {lang}. You get the surrounding lines as context, then the target line. Explain only the target line.

Reply with JSON only, no code fence, in this shape:
{{"chunks": [{{"jp": "...", "reading": "...", "meaning": "...", "note": "..."}}],
 "grammar": [{{"point": "...", "explanation": "..."}}],
 "spoken": [{{"point": "...", "explanation": "..."}}],
 "literal": "...",
 "natural": "..."}}

- chunks: the target line cut into meaningful pieces (a word with its particles, a verb with its
  endings, a set phrase), in order, covering the whole line except punctuation (no chunk for 、 or 。). "reading" is the kana reading (empty if
  the piece is only kana). "meaning" is short. "note" says the piece's role in the sentence
  (subject, object, reason clause, sentence-ending particle...), or is empty.
- grammar: the grammar patterns used (e.g. 〜ている, 〜から, 〜みたいな感じ), each explained briefly.
- spoken: features of spoken Japanese in the line: contractions (やっぱ for やっぱり, 〜てる for
  〜ている), fillers (あの, まあ), dropped particles, casual register. Empty list if none.
- literal: a word-for-word translation that follows the Japanese structure.
- natural: a natural translation."""


def _key():
    key = db.get_settings()["openrouter_key"]
    if not key:
        raise RuntimeError("Translation needs an OpenRouter API key. Add it in Settings → Transcription.")
    return key


def _chat(system, user, max_tokens):
    """One completion from the translation model. Reasoning is off: thinking tokens count against
    max_tokens and used to cut the answer short."""
    body = {"model": db.get_settings()["translation_model"], "temperature": 0.2, "max_tokens": max_tokens,
            "reasoning": {"enabled": False},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
    req = urllib.request.Request(API, json.dumps(body).encode(),
                                 {"Content-Type": "application/json", "Authorization": f"Bearer {_key()}"})
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            res = json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"OpenRouter error {e.code}: {e.read()[:200].decode(errors='replace')}") from e
    choice = res["choices"][0]
    text = (choice["message"]["content"] or "").strip()
    if not text:
        raise RuntimeError("The model returned an empty answer.")
    if choice.get("finish_reason") == "length":  # cut off: never cache half an answer
        raise RuntimeError("The answer was cut off. Try again.")
    return text


def _user_message(line, before, after, task):
    return (f"Context before:\n{chr(10).join(before) or '(none)'}\n\n"
            f"Context after:\n{chr(10).join(after) or '(none)'}\n\n"
            f"Target line:\n{line}\n\n{task}")


def context_of(segments, index):
    """The lines sent as context for line `index`."""
    return ([s["text"] for s in segments[max(0, index - CONTEXT_BEFORE):index]],
            [s["text"] for s in segments[index + 1:index + 1 + CONTEXT_AFTER]])


def translate_text(line, before, after, lang):
    text = _chat(PROMPT.format(lang=lang),
                 _user_message(line, before, after, f"Translate only the target line into {lang}."), 400)
    if len(text) > 1 and text[0] in "\"“" and text[-1] in "\"”":  # the line itself, not a quote of it
        text = text[1:-1].strip()
    return text


def breakdown(line, before, after, lang):
    """Chunks, grammar, spoken-language notes and translations of one line, as a dict."""
    text = _chat(BREAKDOWN_PROMPT.format(lang=lang),
                 _user_message(line, before, after, "Break down only the target line. Reply with the JSON only."), 3000)
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)  # in case the model adds a fence anyway
    try:
        data = json.loads(text[text.index("{"):text.rindex("}") + 1])
    except ValueError as e:
        raise RuntimeError("The breakdown could not be read. Try again.") from e
    return {"chunks": data.get("chunks") or [], "grammar": data.get("grammar") or [],
            "spoken": data.get("spoken") or [], "literal": data.get("literal") or "",
            "natural": data.get("natural") or ""}


def cached_translation(episode_id, index, lang):
    with connect() as conn:
        row = conn.execute("SELECT text FROM translations WHERE episode_id=? AND seg_index=? AND lang=?",
                           (episode_id, index, lang)).fetchone()
    return row["text"] if row else None


def translate_line(episode_id, index):
    lang = db.get_settings()["translation_language"]
    if (text := cached_translation(episode_id, index, lang)) is not None:
        return text
    _key()
    segments = json.loads((TRANSCRIPT_DIR / f"{episode_id}.json").read_text())["segments"]
    if not 0 <= index < len(segments):
        raise ValueError("No such line.")
    text = translate_text(segments[index]["text"], *context_of(segments, index), lang)
    with connect() as conn:
        conn.execute("INSERT OR REPLACE INTO translations(episode_id, seg_index, lang, text) VALUES (?,?,?,?)",
                     (episode_id, index, lang, text))
    return text


BATCH_PROMPT = """You translate Japanese podcast or video transcripts for a language learner.
You get a few lines of context, then numbered target lines that follow each other. Translate every
target line into {lang}, one translation per line, in order. Use the context and the other lines to
resolve omitted subjects, references and tone, but keep each translation to its own line's content.
Keep the register (casual stays casual), keep names as they are, and stay close to the meaning so the
learner can match each translation with its Japanese line.
Reply with a JSON array of strings only (no code fence), exactly one string per target line."""
BATCH_SIZE = 20


def translate_range(episode_id, start, count):
    """Translate lines [start, start + count) that aren't cached yet, in one request.
    Returns {index: translation} for the whole range."""
    lang = db.get_settings()["translation_language"]
    segments = json.loads((TRANSCRIPT_DIR / f"{episode_id}.json").read_text())["segments"]
    stop = min(len(segments), start + min(count, BATCH_SIZE))
    if not 0 <= start < stop:
        raise ValueError("No such line.")
    have = all_translations(episode_id, lang)
    missing = [i for i in range(start, stop) if i not in have]
    if missing:
        # One block: lines in between that were translated alone keep their translation.
        out = _translate_block(segments, missing[0], missing[-1] + 1, lang)
        with connect() as conn:
            for i, t in out.items():
                if i not in have:
                    have[i] = t
                    conn.execute("INSERT OR REPLACE INTO translations(episode_id, seg_index, lang, text) VALUES (?,?,?,?)",
                                 (episode_id, i, lang, t))
    return {i: have[i] for i in range(start, stop)}


def _translate_block(segments, lo, hi, lang):
    """{index: translation} for lines [lo, hi). If the model merges or skips lines, the block is
    split in two and each half is asked again."""
    before = [s["text"] for s in segments[max(0, lo - CONTEXT_BEFORE):lo]]
    after = [s["text"] for s in segments[hi:hi + CONTEXT_AFTER]]
    targets = "\n".join(f"{n + 1}. {segments[i]['text']}" for n, i in enumerate(range(lo, hi)))
    user = (f"Context before:\n{chr(10).join(before) or '(none)'}\n\n"
            f"Context after:\n{chr(10).join(after) or '(none)'}\n\n"
            f"Target lines ({hi - lo}):\n{targets}\n\n"
            f"Reply with a JSON array of {hi - lo} {lang} translations.")
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", _chat(BATCH_PROMPT.format(lang=lang), user, 6000))
    try:
        out = json.loads(text[text.index("["):text.rindex("]") + 1])
        ok = len(out) == hi - lo and all(isinstance(t, str) and t.strip() for t in out)
    except ValueError:
        ok = False
    if ok:
        return {i: t.strip() for i, t in zip(range(lo, hi), out)}
    if hi - lo == 1:
        return {lo: translate_text(segments[lo]["text"], before, after, lang)}
    mid = (lo + hi) // 2
    return {**_translate_block(segments, lo, mid, lang), **_translate_block(segments, mid, hi, lang)}


def all_translations(episode_id, lang=None):
    lang = lang or db.get_settings()["translation_language"]
    with connect() as conn:
        rows = conn.execute("SELECT seg_index, text FROM translations WHERE episode_id=? AND lang=?", (episode_id, lang))
        return {r["seg_index"]: r["text"] for r in rows}
