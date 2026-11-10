# Mimizuku 🦉

**Listen to Japanese podcasts and watch YouTube videos on your phone or computer with a synchronized transcript, tap any word for its definition, and save sentences to Anki in one tap.**

Mimizuku runs on your own computer: your graphics card turns the audio into text, and your phone or any web browser displays a simple app to listen and read. It is free and private, with no subscription and no cloud service.

## Features

- **Podcasts**: add a show with a Spotify, Apple Podcasts, or RSS link. New episodes appear automatically.
- **YouTube**: paste a video link to add it to your YouTube list, or a playlist link (`youtube.com/playlist?list=…`) to add the whole playlist as its own list. Nothing is downloaded until you press **Transcribe**: the video is then downloaded in up to 1080p, transcribed, and plays above its transcript. Refresh a playlist to get its new videos.
- **Search**: the **Search** tab finds podcasts in the Apple Podcasts directory, and searches YouTube for videos, playlists, and channels, and opens a channel's playlists and videos. Add anything with one tap.
- **Transcripts**: one button transcribes an episode. Choose the engine in **Settings → Transcription**:
  - **Whisper large-v3** on your graphics card: free and private. A 15-minute episode takes about 30 seconds.
  - **MAI-Transcribe-2** online (Microsoft, through [OpenRouter](https://openrouter.ai)): more accurate on hard speech, a few seconds per episode, about $0.10 per hour of audio. It needs an OpenRouter API key, and the audio is sent to Microsoft.
- **Player**: the transcript scrolls with the audio and highlights each word as it is spoken. Jump between lines, loop a line until you understand it, and change the speed. On a computer, the video sits next to its transcript, and the keyboard works too: **Space** plays or pauses, **←** and **→** move between lines, **L** loops the line, and **T** shows or hides every translation.
- **Translations on demand**: tap the translate icon on a line to see it in your language, with the neighboring lines as context, or translate every line of an episode at once with the button at the top of the player. For a hard video, watch it with the translations first, then hide them. Translations use an OpenRouter key, and a line costs a tiny fraction of a cent. Choose the language in **Settings → Translation**.
- **Favorite lines**: star a line to keep it, with its own audio clip, even after the episode is deleted. The **Favorites** tab plays each line once or in a loop, translates it, and breaks it down into its words, grammar, and features of spoken Japanese.
- **Dictionary**: tap a word to see its definition. Conjugated forms are recognized (見放してない → 見放す). Works with any Yomitan dictionary. Words you already have in Anki, in any deck, are marked, and so are cards waiting for Anki to open. Tap a word inside a definition to look it up too, then go back.
- **Immersion stats** (the **Statistics** tab): Day, Week, Month, and Year tabs with your time, the change since the previous period, lookups, distinct words, and Anki cards; an evolution chart; streak, daily and monthly averages; and an activity heatmap of the last 26 weeks. If the [Mikan](https://addons.mozilla.org/firefox/addon/mikan-tracker/) extension is installed in Chromium, Chrome or Brave on the same computer, the time it tracked on YouTube is added automatically.
- **Anki**: one tap creates a card with the word, the sentence, the sentence audio, the word’s pronunciation, and the definitions. Cards from videos also get a picture of the scene.

## Requirements

- A **Linux** computer with an **NVIDIA graphics card** (6 GB of video memory or more)
- About **10 GB** of free disk space
- An **iPhone** or **Android** phone, or another computer with a web browser

The commands below are for **Debian, Ubuntu and their derivatives**. On other distributions, install the same programs with your package manager.

## Installation

Run each command in a terminal. Commands starting with `sudo` ask for your password.

### 1. Check the graphics card driver

```bash
nvidia-smi
```

You should see a table with your graphics card. If the command is not found, install the NVIDIA driver with your distribution's tools ([Debian](https://wiki.debian.org/NvidiaGraphicsDrivers), [Ubuntu](https://ubuntu.com/server/docs/nvidia-drivers-installation)), then restart.

### 2. Install the required tools

```bash
sudo apt update
sudo apt install -y git ffmpeg curl
curl -LsSf https://astral.sh/uv/install.sh | sh
```

`uv` installs Python and the app's components. Close and reopen the terminal afterwards, then check that `uv --version` works.

### 3. Download and install Mimizuku

```bash
git clone https://github.com/equipedenuit/mimizuku ~/mimizuku
cd ~/mimizuku
uv venv --python 3.11 .venv
uv pip install --python .venv torch --index-url https://download.pytorch.org/whl/cu128
uv pip install --python .venv -r requirements.txt
.venv/bin/python -c "import stable_whisper; stable_whisper.load_faster_whisper('large-v3')"
```

This downloads about 7 GB, including the speech recognition model, and can take a while.

### 4. Start Mimizuku

```bash
cd ~/mimizuku
./run-server.sh
```

Open **http://127.0.0.1:8780** in a browser on your computer. Add a podcast, a YouTube video, or a YouTube playlist with the **+** button of the **Library** tab, then press **Transcribe** on an episode or video. Stop the app with **Ctrl+C**. Step 8 makes it start automatically.

### 5. Add dictionaries

Mimizuku uses dictionaries in Yomitan format (`.zip` files):

- Japanese → English: [Jitendex](https://jitendex.org/)
- Other languages and monolingual dictionaries: [Yomitan dictionary list](https://yomitan.wiki/dictionaries/)

In Mimizuku, open **Settings** (⚙️) → **Import Dictionary…**. You can import several dictionaries and reorder them on the same page.

### 6. Set up Anki (optional)

1. Install [Anki](https://apps.ankiweb.net/) on your computer.
2. In Anki, go to **Tools → Add-ons → Get Add-ons** and enter `2055492159` to install **AnkiConnect**. Restart Anki.
3. Download `Lapis.apkg` from [Lapis](https://github.com/donkuri/lapis/releases/latest) and open it in Anki (**File → Import**). This adds the card type Mimizuku uses by default. You can use another note type instead (see below).
4. For word pronunciations, also install **Local Audio Server for Yomichan** (code `1045800357`) and its audio files by following [its guide](https://github.com/Aquafina-water-bottle/local-audio-yomichan). Choose the MP3 version if you study on an iPhone.

By default, cards use the Lapis note type and go to the **Podcasts** deck (podcasts) or the **YouTube** deck (videos). In **Settings → Anki** you can connect to another AnkiConnect address, and give podcasts and videos their own deck, note type, and fields. Each field is filled with a marker such as `{expression}`, `{sentence}`, `{sentence-audio}` or `{glossary}`, or with your own text. Anki must be open on your computer. If it is closed, cards are kept and sent as soon as it opens: the app shows how many are waiting, and their words are marked **Queued**. Sync Anki to review them on your phone.

### 7. Access Mimizuku from your phone or another computer

[Tailscale](https://tailscale.com/) connects your devices through a free private network, so you can use Mimizuku anywhere without exposing it to the internet.

1. Create a free account on [tailscale.com](https://tailscale.com/).
2. Install it on your computer and sign in using the link that appears:
   ```bash
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up
   sudo tailscale set --operator=$USER
   ```
3. Install the **Tailscale** app on your phone and sign in with the same account.
4. Make Mimizuku available to your devices:
   ```bash
   tailscale serve --bg 8780
   ```
   The first time, open the link it shows to enable HTTPS, then run the command again.
5. Get your address with `tailscale serve status`. It looks like `https://my-pc.tail1234.ts.net/`.
6. Open this address in a browser on any of your devices. On a phone, add it to your home screen: in **Safari** on iPhone (**Share → Add to Home Screen**) or in **Chrome** on Android (**⋮ → Add to Home screen**).

### 8. Start Mimizuku automatically

```bash
mkdir -p ~/.config/systemd/user
cp ~/mimizuku/deploy/mimizuku.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now mimizuku
loginctl enable-linger "$USER"
```

Mimizuku now starts with your computer. Check it with `systemctl --user status mimizuku`.

## Troubleshooting

| Problem | Solution |
|---|---|
| The phone cannot find the server | Make sure the Tailscale app is on, then turn it off and on again. |
| The app does not respond | Check that the computer is on and that `systemctl --user status mimizuku` shows *active*. |
| Tailscale does not start after a system update | Restart the computer. |
| A transcription fails | See the log: `tail -50 ~/mimizuku/data/worker.log` |
| A YouTube video fails to download | Update the downloader: `uv pip install --python ~/mimizuku/.venv -U yt-dlp yt-dlp-ejs`, then press **Retry**. |
| “Anki is closed” when adding a card | Open Anki on your computer. The card is sent automatically. |

## Good to know

- The graphics card is only used during transcription and is released 3 minutes after the last one.
- Episodes, videos, transcripts, favorite lines, and dictionaries are stored on your computer in `~/mimizuku/data/`. Your phone or browser only keeps your playback positions and speed.
- A 1080p video takes roughly 150 to 250 MB per 10 minutes on your computer.
- To free space, delete an episode or video with the 🗑 button in the player, or remove a whole podcast from its page. Deleted podcast episodes do not come back when the feed refreshes.
- Restart: `systemctl --user restart mimizuku`. Logs: `journalctl --user -u mimizuku`.

## Credits and license

Licensed under **GPL-3.0**. The definition display reuses code from Hachidori, GameSentenceMiner, Hoshi Reader and Yomitan (see `web/vendor/ATTRIBUTION.md`). App icon: [OpenMoji](https://openmoji.org/library/emoji-1F989/) owl (CC BY-SA 4.0), recolored.
