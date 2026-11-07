# Mimizuku 🦉

**Listen to Japanese podcasts on your phone, with a live transcript you can tap for definitions, and turn any sentence into an Anki flashcard.**

Mimizuku runs on your own computer. Your computer does the heavy work (turning speech into text), and your phone shows a simple app to listen and read. It's free: no subscription, no cloud service.

> This is a personal project shared as-is. It works well for me, but expect to spend an hour or two setting it up, and some comfort with the terminal helps.

## What it does

- **Podcasts**: paste a Spotify, Apple Podcasts or RSS link. New episodes appear automatically.
- **Transcripts**: press "Transcrire" on an episode. Your graphics card writes down everything that is said, with the time of every word. A 15-minute episode takes about 30 seconds.
- **Player**: the text scrolls with the audio and highlights each word as it is spoken. You can jump to the previous or next sentence, repeat a sentence in a loop, and change the speed.
- **Dictionary**: tap any word to see its definition, like Yomitan. Conjugated words are recognized (見放してない → 見放す). You bring your own dictionaries.
- **Anki**: one button creates a flashcard with the word, the sentence, **the audio of that sentence**, the word's pronunciation and the definitions.

The app's interface is in French.

## What you need

| Thing | Why |
|---|---|
| A **Linux** computer with an **NVIDIA graphics card** (tested on an RTX 5080) | Speech-to-text runs on the graphics card. It uses about 5 GB of video memory, only while transcribing. |
| **Python 3.11**, [**uv**](https://docs.astral.sh/uv/) and **ffmpeg** | To install and run the app. |
| [**Anki**](https://apps.ankiweb.net/) on the computer, with the add-ons **AnkiConnect** and **Local Audio Server for Yomichan**, and the [**Lapis**](https://github.com/donkuri/lapis) card type | To create flashcards and add word pronunciations. |
| **Japanese dictionaries in Yomitan format** (`.zip` files) | For definitions. None are included: you import your own from the app's settings. |
| [**Tailscale**](https://tailscale.com/) (free) on the computer and the phone | To reach the app from your phone, at home or outside, safely. It creates a private network between your own devices, so nothing is opened to the internet. |

## Install

Open a terminal and run:

```bash
git clone https://github.com/equipedenuit/mimizuku ~/mimizuku
cd ~/mimizuku
uv venv --python 3.11 .venv
uv pip install --python .venv torch --index-url https://download.pytorch.org/whl/cu128
uv pip install --python .venv -r requirements.txt
```

Download the speech-to-text model once (about 3 GB):

```bash
.venv/bin/python -c "import stable_whisper; stable_whisper.load_faster_whisper('large-v3')"
```

Start the app:

```bash
./run-server.sh
```

Open http://127.0.0.1:8780 in a browser on the computer: you should see the app.

## Use it on your phone

1. Install Tailscale on the computer and on the phone, and sign in with the same account on both.
2. On the computer, run `tailscale serve --bg 8780`. The first time, Tailscale gives you a link to turn on HTTPS for your account: open it and accept.
3. Run `tailscale serve status` to see your app's address, something like `https://my-pc.tail1234.ts.net/`.
4. Open that address on the phone. On an iPhone, use **Safari**, then **Share → Add to Home Screen** to get an app icon.

## Start it automatically

So you don't have to run `./run-server.sh` by hand each time, there is a ready-made service file in `deploy/mimizuku.service`. Open it to see the three commands to install it. Your phone will then find the app as soon as the computer is on.

## Good to know

- **Your graphics card is freed automatically.** Transcription runs as a separate program that stops 3 minutes after the last job, so the card is free for games or anything else.
- **Anki must be open on the computer** to add cards. If it's closed, cards wait and are sent as soon as Anki opens. Sync Anki to see them on your phone.
- **Cards go to the "Podcasts" deck** with the Lapis card type. Both names are set at the top of `app/anki.py`.
- **Everything stays on your computer**: episodes, transcripts and dictionaries are stored in the `data/` folder.

## How it's built (for the curious)

| Part | What it does |
|---|---|
| `app/server.py` | A small web server (FastAPI) on `127.0.0.1:8780`. It serves the app, checks for new episodes every 6 hours, and starts the transcription worker when needed. |
| `app/worker.py` | Transcribes episodes with Whisper **large-v3** (faster-whisper + stable-ts) on the graphics card, then exits when idle. |
| `app/feeds.py` | Reads podcast feeds and finds the public feed behind Spotify and Apple links. |
| `app/dictionary.py` | Imports Yomitan dictionaries into a local database and looks words up, using Sudachi to find the dictionary form of conjugated words. |
| `app/anki.py` | Creates the cards through AnkiConnect, cuts the sentence audio with ffmpeg, and keeps a waiting list while Anki is closed. |
| `web/` | The phone app itself: plain HTML, CSS and JavaScript, no framework. |

## Credits and license

- License: **GPL-3.0** (see `LICENSE`).
- The way definitions are displayed reuses the renderer from **Hachidori**, which itself comes from GameSentenceMiner, Hoshi Reader and Yomitan (details in `web/vendor/ATTRIBUTION.md`). The dictionary settings are inspired by Hoshi Reader.
- App icon: the owl from **[OpenMoji](https://openmoji.org/library/emoji-1F989/)** (CC BY-SA 4.0), recolored. See `web/icons/CREDITS.txt`.
