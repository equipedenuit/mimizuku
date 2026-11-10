"""Online transcription with Microsoft MAI-Transcribe-2 through OpenRouter (optional engine).

The whole episode is sent in one request, as a light mono MP3. MAI returns a timestamp for every
character, so no local model is needed: sentences are rebuilt from the characters, cut after
sentence-ending punctuation or at pauses. In a test on a 34-minute let's play, 98 % of the lines
started within 1 s of human subtitles, for $0.10 per hour of audio.
"""
import base64
import json
import subprocess
import urllib.error
import urllib.request

API = "https://openrouter.ai/api/v1/audio/transcriptions"
MODEL = "microsoft/mai-transcribe-2"
SENTENCE_END = set("。！？!?")
PAUSE_S = 1.0      # a silence this long also ends a sentence
MAX_CHARS = 80     # very long runs without punctuation are cut at the next comma or pause


def _compressed_mp3(path, duration):
    # Mono speech at 48 kb/s (32 kb/s past 45 min) keeps the request small: ~12 MB for 34 min.
    rate = "48k" if (duration or 0) < 45 * 60 else "32k"
    out = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", "16000",
                          "-b:a", rate, "-f", "mp3", "-"], capture_output=True, check=True, timeout=600)
    return out.stdout


def transcribe(path, api_key, duration=None):
    """Returns (segments in Mimizuku's transcript format, cost in dollars)."""
    if not api_key:
        raise RuntimeError("MAI-Transcribe needs an OpenRouter API key. Add it in Settings → Transcription.")
    body = {
        "model": MODEL, "language": "ja", "response_format": "verbose_json",
        "timestamp_granularities": ["word", "segment"],
        "input_audio": {"data": base64.b64encode(_compressed_mp3(path, duration)).decode(), "format": "mp3"},
    }
    req = urllib.request.Request(API, json.dumps(body).encode(),
                                 {"Content-Type": "application/json", "Authorization": f"Bearer {api_key}"})
    try:
        with urllib.request.urlopen(req, timeout=1800) as r:
            res = json.loads(r.read())
    except urllib.error.HTTPError as e:
        detail = e.read()[:300].decode(errors="replace")
        raise RuntimeError(f"OpenRouter error {e.code}: {detail}") from e
    return _sentences(res.get("words") or []), (res.get("usage") or {}).get("cost")


def _sentences(chars):
    segments, cur = [], []

    def flush():
        text = "".join(c["word"] for c in cur).strip()
        if text:
            segments.append({
                "start": round(cur[0]["start"], 3), "end": round(cur[-1]["end"], 3), "text": text,
                "words": [{"start": round(c["start"], 3), "end": round(c["end"], 3), "word": c["word"]} for c in cur],
            })
        cur.clear()

    for c in chars:
        if cur and c["start"] - cur[-1]["end"] > PAUSE_S:
            flush()
        cur.append(c)
        if c["word"] in SENTENCE_END or (len(cur) >= MAX_CHARS and c["word"] in "、,"):
            flush()
    flush()
    return segments
