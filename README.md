# Mimizuku 🦉

**Listen to Japanese podcasts on your phone, with a live transcript you can tap for definitions, and turn any sentence into an Anki flashcard.**

Mimizuku runs on your own computer. Your computer does the heavy work (turning speech into text), and your phone shows a simple app to listen and read. It's free: no subscription, no cloud service.

> This is a personal project shared as-is. The guide below walks you through every step. Plan about an hour, mostly waiting for downloads.

## What it does

- **Podcasts**: paste a Spotify, Apple Podcasts or RSS link. New episodes appear automatically.
- **Transcripts**: press "Transcrire" on an episode. Your graphics card writes down everything that is said, with the time of every word. A 15-minute episode takes about 30 seconds.
- **Player**: the text scrolls with the audio and highlights each word as it is spoken. You can jump to the previous or next sentence, repeat a sentence in a loop, and change the speed.
- **Dictionary**: tap any word to see its definition, like Yomitan. Conjugated words are recognized (見放してない → 見放す). You bring your own dictionaries.
- **Anki**: one button creates a flashcard with the word, the sentence, **the audio of that sentence**, the word's pronunciation and the definitions.

The app's interface is in French. The words you'll need: *Ajouter* = Add, *Transcrire* = Transcribe, *Réglages* = Settings, *Importer un dictionnaire* = Import a dictionary.

## What you need

- A computer running **Linux** with an **NVIDIA graphics card**. It was tested on an RTX 5080. Any recent NVIDIA card with at least 6 GB of video memory should work.
- About **10 GB of free disk space**, plus room for the podcast episodes you download.
- A **phone** (iPhone or Android).

The commands below are for **Ubuntu** and distributions based on it (Linux Mint, Pop!_OS, PikaOS…). On another distribution, install the same programs with your own package manager.

---

## Step-by-step setup

Each step tells you how to check that it worked before moving on. To run a command, open a **terminal**, paste the command and press Enter. When a command starts with `sudo`, it asks for your password. Nothing appears while you type it, which is normal.

### Step 1: Check your graphics card driver

```bash
nvidia-smi
```

✅ **It works** if you see a table with the name of your graphics card.

❌ **If you get "command not found"**, install the NVIDIA driver, then restart the computer:

```bash
sudo ubuntu-drivers install
```

### Step 2: Install the basic tools

```bash
sudo apt update
sudo apt install -y git ffmpeg curl
```

- **git** downloads Mimizuku.
- **ffmpeg** cuts audio clips.
- **curl** downloads the installers used in the next steps.

✅ **Check:** `ffmpeg -version` prints a version number.

### Step 3: Install uv (it installs Python for you)

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

**Close the terminal and open a new one** so it finds `uv`.

✅ **Check:** `uv --version` prints a version number.

### Step 4: Download Mimizuku and its components

```bash
git clone https://github.com/equipedenuit/mimizuku ~/mimizuku
cd ~/mimizuku
uv venv --python 3.11 .venv
uv pip install --python .venv torch --index-url https://download.pytorch.org/whl/cu128
uv pip install --python .venv -r requirements.txt
```

This downloads about 4 GB and can take several minutes.

✅ **Check:** the last command ends without a red `error`.

### Step 5: Download the speech-to-text model

```bash
cd ~/mimizuku
.venv/bin/python -c "import stable_whisper; stable_whisper.load_faster_whisper('large-v3')"
```

This downloads Whisper large-v3 (about 3 GB). You only do this once.

### Step 6: Start Mimizuku for the first time

```bash
cd ~/mimizuku
./run-server.sh
```

Leave this terminal open, and open **http://127.0.0.1:8780** in a browser on the computer.

✅ **It works** if you see the Mimizuku page.

**Try it:** click *Ajouter un podcast*, paste a podcast link (Spotify, Apple Podcasts or RSS), then press *Transcrire* on an episode.

You can stop Mimizuku with **Ctrl+C** in the terminal. Step 10 makes it start by itself.

### Step 7: Add dictionaries

Mimizuku uses dictionaries in **Yomitan format** (`.zip` files). None are included, so you choose your own:

- **Japanese → English:** [Jitendex](https://jitendex.org/) is an excellent free choice.
- **More dictionaries** (Japanese → Japanese, pitch accent, kanji…): see the [Yomitan dictionary list](https://yomitan.wiki/dictionaries/).

To import one: in Mimizuku, open **Réglages** (the ⚙️ gear icon), then **Importer un dictionnaire (.zip)**, and pick the file. You can import several dictionaries and change their order on the same page.

✅ **Check:** open a transcribed episode and tap a word. Its definition appears.

### Step 8: Set up Anki (for flashcards)

Skip this step if you don't use Anki.

1. **Install Anki on the computer**: download the Linux version from [apps.ankiweb.net](https://apps.ankiweb.net/) and follow the instructions on that page.
2. **Install AnkiConnect**, which lets Mimizuku create cards. In Anki: **Tools → Add-ons → Get Add-ons…**, enter the code `2055492159`, then restart Anki.
3. **Install the Lapis card type**: download `Lapis.apkg` from the [Lapis releases page](https://github.com/donkuri/lapis/releases/latest), then in Anki: **File → Import** and choose that file.
4. **(Optional) Word pronunciations**: install the add-on *Local Audio Server for Yomichan* (code `1045800357`), then download its audio files by following [its guide](https://github.com/Aquafina-water-bottle/local-audio-yomichan). Choose the **MP3** version if you review on an iPhone. Without this add-on, cards are still created, just without the word's pronunciation.

✅ **Check:** with Anki open, tap a word in Mimizuku, then **+ Anki**. A card appears in the **Podcasts** deck.

**Anki must be open on the computer** for cards to be added. If it's closed, cards wait and are sent as soon as you open it. To review on your phone, sync Anki on the computer, then on the phone (AnkiMobile on iPhone, AnkiDroid on Android).

### Step 9: Open Mimizuku on your phone with Tailscale

[Tailscale](https://tailscale.com/) is a free app that connects your own devices together privately, even when you're away from home. Nothing is opened to the internet: only your devices can reach Mimizuku.

1. **Create a free Tailscale account** at [tailscale.com](https://tailscale.com/).
2. **Install Tailscale on the computer:**
   ```bash
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up
   sudo tailscale set --operator=$USER
   ```
   `tailscale up` shows a link: open it and sign in. The last command lets you manage Tailscale without `sudo`.
3. **Install the Tailscale app on your phone** (App Store or Google Play), sign in with **the same account**, and turn it on.
4. **Share Mimizuku with your devices:**
   ```bash
   tailscale serve --bg 8780
   ```
   The first time, it shows a link to turn on HTTPS for your account: open it, accept, then run the command again.
5. **Find your address:**
   ```bash
   tailscale serve status
   ```
   It looks like `https://my-pc.tail1234.ts.net/`.
6. **On the phone**, open that address:
   - **iPhone:** in **Safari**, tap **Share → Add to Home Screen**.
   - **Android:** in Chrome, tap **⋮ → Add to Home screen**.

✅ **It works** if Mimizuku opens on the phone. This setting is kept when you restart the computer.

### Step 10: Start Mimizuku automatically

So that Mimizuku is always available when the computer is on:

```bash
mkdir -p ~/.config/systemd/user
cp ~/mimizuku/deploy/mimizuku.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now mimizuku
loginctl enable-linger "$USER"
```

The last command starts Mimizuku as soon as the computer boots, even before you log in. If Mimizuku is still running in a terminal from step 6, stop it with Ctrl+C first.

✅ **Check:** `systemctl --user status mimizuku` shows **active (running)**.

🎉 **You're done!**

---

## If something goes wrong

| Problem | What to do |
|---|---|
| The phone says it **can't find the server** | Check that the Tailscale app is turned **on** on the phone. Then turn it off and on again. |
| The phone can't connect at all | Check that the computer is on, and that `systemctl --user status mimizuku` shows *active*. |
| Tailscale won't start after a system update ("no tailscaled process") | **Restart the computer.** A system update probably replaced the Linux kernel, and Tailscale only works again after a restart. |
| "Anki est fermé" when adding a card | Normal: open Anki on the computer and the card is sent automatically. |
| Transcription fails | Check the log: `tail -50 ~/mimizuku/data/worker.log`. Make sure step 5 finished. |
| The app looks outdated on the phone | Close the app completely and reopen it. |

## Good to know

- **Your graphics card is freed automatically.** Transcription runs as a separate program that stops 3 minutes after the last job, so the card stays free for games or anything else.
- **Everything stays on your computer.** Episodes, transcripts and dictionaries are stored in `~/mimizuku/data/`.
- **Cards go to the "Podcasts" deck** with the Lapis card type. Both names are set at the top of `app/anki.py`.
- **Useful commands:** `systemctl --user restart mimizuku` (restart), `systemctl --user stop mimizuku` (stop), `journalctl --user -u mimizuku` (logs).

## How it's built (for the curious)

| Part | What it does |
|---|---|
| `app/server.py` | A small web server (FastAPI) on `127.0.0.1:8780`. It serves the app, checks for new episodes every 6 hours, and starts the transcription worker when needed. |
| `app/worker.py` | Transcribes episodes with Whisper **large-v3** (faster-whisper + stable-ts) on the graphics card, then exits when idle. |
| `app/feeds.py` | Reads podcast feeds and finds the public feed behind Spotify and Apple links. |
| `app/dictionary.py` | Imports Yomitan dictionaries into a local database and looks words up, using Sudachi to find the dictionary form of conjugated words. |
| `app/anki.py` | Creates the cards through AnkiConnect, cuts the sentence audio with ffmpeg, and keeps a waiting list while Anki is closed. |
| `web/` | The phone app itself: plain HTML, CSS and JavaScript, no framework. |

Notes for anyone changing the code are in `docs/DEVELOPMENT.md`.

## Credits and license

- License: **GPL-3.0** (see `LICENSE`).
- The way definitions are displayed reuses the renderer from **Hachidori**, which itself comes from GameSentenceMiner, Hoshi Reader and Yomitan (details in `web/vendor/ATTRIBUTION.md`). The dictionary settings are inspired by Hoshi Reader.
- App icon: the owl from **[OpenMoji](https://openmoji.org/library/emoji-1F989/)** (CC BY-SA 4.0), recolored. See `web/icons/CREDITS.txt`.
