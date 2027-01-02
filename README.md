<p align="center"><img src="web/icons/icon-192.png" width="96" alt="" style="border-radius:22px"></p>

<h1 align="center">Mimizuku</h1>

<p align="center"><b>Learn Japanese from the podcasts and videos you actually enjoy.</b></p>

Mimizuku turns Japanese podcasts and YouTube videos into reading material. Each episode you transcribe gets a transcript that follows the audio word by word. Tap any word to see its meaning, keep the lines that matter, and send new words to Anki in one tap.

Mimizuku runs on your own computer, and your phone or any web browser becomes the player. Transcripts come either from Whisper, free and private on your graphics card, or from MAI-Transcribe-2, an online engine that handles hard speech better. Translations and line breakdowns are optional online features. Everything else works without an account or a subscription.

## Features

### Listen and read

<p align="center">
  <img src="docs/screenshots/library.jpg" alt="Library with podcasts and YouTube videos" width="300">
  <img src="docs/screenshots/player.jpg" alt="Player with a transcript written vertically, as in a book, that follows the audio" width="300">
</p>

<p align="center"><img src="docs/screenshots/desktop.jpg" alt="The player on a computer, with the video next to the transcript" width="100%"></p>

- **Podcasts and YouTube in one library.** Add a show with its Spotify, Apple Podcasts, or RSS link, or paste a YouTube video, playlist, or channel. New episodes appear on their own. Swipe an episode right to mark it as played, or left to delete it; episodes played to the end are marked automatically.
- **Audiobooks.** Press **+**, and then choose **Import Audiobook…** to add a book from a single audio file or from one file per chapter. Chapters become separate entries that can be transcribed one by one or all at once, and the next chapter plays automatically.
- **Built-in search.** The **Search** tab finds podcasts in the Apple Podcasts directory, as well as YouTube videos, playlists, and channels.
- **Transcripts in seconds.** One button transcribes an episode, with the engine of your choice in **Settings**.
- **A player made for reading.** The transcript scrolls with the audio and lights up each word as it is spoken. The lines are written vertically, as in a Japanese book, or horizontally. Loop a line until it clicks, move from line to line, and slow the speed down when needed.

### Understand

<p align="center">
  <img src="docs/screenshots/dict.jpg" alt="Dictionary with the definitions of a word" width="300">
  <img src="docs/screenshots/favorites.jpg" alt="Favorite line broken down into words and grammar" width="300">
</p>

- **Instant dictionary.** Tap a word to see its definitions. Conjugated forms are recognized, so 見放してない leads to 見放す. Any Yomitan dictionary works.
- **Translations on demand.** Translate a single line, or every line of an episode at once. For a hard video, watch it with the translations first, then hide them and watch it again.
- **Line breakdowns.** In **Favorites**, Mimizuku splits a line into its words, explains the grammar and the features of spoken Japanese, and gives both a literal and a natural translation.

### Remember

- **Anki cards in one tap.** Each card holds the word, the sentence, its audio, the pronunciation, and the definitions. Cards from videos also get a picture of the scene. Words already in Anki are marked.
- **Favorite lines.** Star a line to keep it in **Favorites**, with its own audio clip, so it stays playable even after the episode is deleted.

### Track your progress

<p align="center">
  <img src="docs/screenshots/stats.jpg" alt="Statistics for one week" width="300">
</p>

- **Statistics.** See the time listened for any week, month, or year, with one bar per day, week, or month, along with lookups, new words, and Anki cards. A streak counter shows your consistency. Time watched on YouTube in the browser is included when the [Mikan](https://addons.mozilla.org/firefox/addon/mikan-tracker/) extension is installed.

## Choosing between local and online

Mimizuku offers two transcription engines. Choose one in **Settings**, and switch at any time.

| | Whisper, on your computer | MAI-Transcribe-2, online |
|---|---|---|
| **Cost** | Free | About $0.10 per hour of audio |
| **Accuracy** | Very good on clear speech | Better on fast, casual, or noisy speech |
| **Speed** | About 30 seconds for a 15-minute episode | A few seconds per episode |
| **Hardware** | An NVIDIA graphics card with 6 GB of video memory or more | No graphics card needed |
| **Privacy** | The audio never leaves your computer | The audio is sent to Microsoft through OpenRouter |
| **Account** | None | An [OpenRouter](https://openrouter.ai) key |

Translations and line breakdowns always run online, with Claude Haiku through the same OpenRouter key. Without a key, use Whisper: everything else works.

Keep in mind:

- **The computer must stay on.** Mimizuku runs on your computer, and your phone only displays it. Whichever engine you choose, the computer has to be on and awake whenever you use the app.
- **Nothing happens live.** An episode is transcribed before you watch it, and translations are made on request. Mimizuku cannot follow a live stream or translate speech as it happens.

### What the online features cost

These estimates use the prices of November 2026 and a talkative video, about 750 lines per hour. OpenRouter adds a small fee when you buy credits.

| Hours per month | MAI-Transcribe-2 only | MAI-Transcribe-2 and every line translated |
|---|---|---|
| 5 hours (about 10 minutes a day) | $0.50 | $0.60 |
| 10 hours | $1.00 | $1.20 |
| 30 hours (about 1 hour a day) | $3.00 | $3.60 |
| 60 hours | $6.00 | $7.20 |

With Whisper, transcription is free, and translating every line costs about $0.02 per hour: 30 hours cost about $0.60 a month. A line breakdown costs about $0.001, so 100 breakdowns cost about $0.10.

## Privacy and risks

Everything Mimizuku stores stays in `~/mimizuku/data/` on your computer, including your OpenRouter and AnkiConnect keys, which are kept unencrypted. Your phone only remembers playback positions and a few display choices. Mimizuku has no analytics.

A service is contacted only when a feature needs it:

| Feature | Service | What it receives |
|---|---|---|
| Podcasts, YouTube, and search | Podcast hosts, Spotify, Apple, YouTube | Requests for feeds, audio, videos, and search terms, with your IP address |
| MAI-Transcribe-2 | OpenRouter, then Microsoft | The full audio of the episode |
| Translations and line breakdowns | OpenRouter, then Anthropic | The line and a few lines around it |
| Anki sync | AnkiWeb, through Anki | Your new cards |

Keep in mind:

- **Mimizuku has no password.** Tailscale limits it to your own devices. Never make it public: do not forward its port, and do not use `tailscale funnel`.
- **Online features cost money.** Set a credit limit on your OpenRouter key, and check the [OpenRouter privacy policy](https://openrouter.ai/privacy) and its data settings.
- **Downloads are for personal study.** Downloading from YouTube may go against its terms of service, and episodes, videos, and transcripts belong to their creators.

## Requirements

- A **Linux** computer
- An **NVIDIA graphics card** with 6 GB of video memory or more, for free transcription with Whisper. Without one, use MAI-Transcribe-2.
- About **10 GB** of free disk space
- An **iPhone**, an **Android** phone, or another computer with a web browser

The commands below are for **Debian, Ubuntu, and their derivatives**. On other distributions, install the same programs with your package manager.

## Installation

Run each command in a terminal. Commands that start with `sudo` ask for your password.

### 1. Check the graphics card driver (Whisper only)

```bash
nvidia-smi
```

A table describing your graphics card should appear. If the command is not found, install the NVIDIA driver with the tools of your distribution ([Debian](https://wiki.debian.org/NvidiaGraphicsDrivers), [Ubuntu](https://ubuntu.com/server/docs/nvidia-drivers-installation)), and then restart the computer.

### 2. Install the required tools

```bash
sudo apt update
sudo apt install -y git ffmpeg curl
curl -LsSf https://astral.sh/uv/install.sh | sh
```

`uv` installs Python and the components of Mimizuku. Close and reopen the terminal, and then check that `uv --version` works.

### 3. Download Mimizuku

```bash
git clone https://github.com/equipedenuit/mimizuku ~/mimizuku
cd ~/mimizuku
uv venv --python 3.11 .venv
uv pip install --python .venv torch --index-url https://download.pytorch.org/whl/cu128
uv pip install --python .venv -r requirements.txt
.venv/bin/python -c "import stable_whisper; stable_whisper.load_faster_whisper('large-v3')"
```

This step downloads about 7 GB, including the Whisper model, so it can take a while. If you only use MAI-Transcribe-2, skip the last command.

### 4. Start Mimizuku

```bash
cd ~/mimizuku
./run-server.sh
```

Open **http://127.0.0.1:8780** in a browser on the same computer. In the **Library** tab, use the **+** button to add a podcast or a video, and then press **Transcribe** on an episode. To stop Mimizuku, press **Ctrl+C**. Step 8 makes it start on its own.

### 5. Add dictionaries

Mimizuku reads dictionaries in the Yomitan format (`.zip` files):

- Japanese to English: [Jitendex](https://jitendex.org/)
- Other languages and Japanese-only dictionaries: [the Yomitan dictionary list](https://yomitan.wiki/dictionaries/)

Open **Settings** with the gear button, and then choose **Import Dictionary…**. Import as many dictionaries as you like, and reorder them on the same page.

### 6. Connect Anki (optional)

1. Install [Anki](https://apps.ankiweb.net/) on your computer.
2. In Anki, open **Tools → Add-ons → Get Add-ons**, enter `2055492159` to install **AnkiConnect**, and restart Anki.
3. Download `Lapis.apkg` from [Lapis](https://github.com/donkuri/lapis/releases/latest) and open it in Anki with **File → Import**. Lapis is the card type Mimizuku uses by default.
4. For word pronunciations, install **Local Audio Server for Yomichan** (code `1045800357`) and its audio files by following [its guide](https://github.com/Aquafina-water-bottle/local-audio-yomichan). On an iPhone, choose the MP3 version.

Cards go to the **Podcasts** deck or the **YouTube** deck. In **Settings → Anki**, you can choose other decks, another note type, and the content of each field.

Anki must be open on the computer to receive cards. When it is closed, Mimizuku keeps the cards and sends them as soon as Anki opens. While Anki is open, new cards are also synced with AnkiWeb, so they reach your phone at its next sync.

### 7. Use Mimizuku on your phone or another computer

[Tailscale](https://tailscale.com/) links your devices through a free private network. Mimizuku then works anywhere, without being exposed to the internet.

1. Create a free account on [tailscale.com](https://tailscale.com/).
2. Install Tailscale on your computer, and sign in with the link that appears:
   ```bash
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up
   sudo tailscale set --operator=$USER
   ```
3. Install the **Tailscale** app on your phone, and sign in with the same account.
4. Share Mimizuku with your devices:
   ```bash
   tailscale serve --bg 8780
   ```
   The first time, open the link that appears to enable HTTPS, and then run the command again.
5. Run `tailscale serve status` to get your address. It looks like `https://my-pc.tail1234.ts.net/`.
6. Open this address in a browser on any of your devices. On a phone, add it to the home screen: **Share → Add to Home Screen** in Safari on iPhone, or **⋮ → Add to Home screen** in Chrome on Android.

### 8. Start Mimizuku automatically

```bash
mkdir -p ~/.config/systemd/user
cp ~/mimizuku/deploy/mimizuku.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now mimizuku
loginctl enable-linger "$USER"
```

Mimizuku now starts with your computer. To check that it is running, use `systemctl --user status mimizuku`.

## Tips

- **Keyboard shortcuts.** In the player on a computer, **Space** plays or pauses, **←** and **→** move between lines, **L** loops the current line, and **T** shows or hides every translation.
- **OpenRouter key.** Enter it in **Settings** to use MAI-Transcribe-2, translations, and line breakdowns.
- **Disk space.** Episodes, videos, transcripts, favorites, and dictionaries are stored in `~/mimizuku/data/`. A 1080p video takes about 150 to 250 MB per 10 minutes. Delete an episode or a video with the trash button in the player, or remove a whole podcast from its page. Deleted podcast episodes do not come back when the feed refreshes.
- **Graphics card.** Whisper only uses it while transcribing, and frees it 3 minutes after the last transcription.

## Troubleshooting

| Problem | Solution |
|---|---|
| The phone cannot reach Mimizuku | Check that the Tailscale app is on, and then turn it off and on again. |
| The app does not respond | Check that the computer is on and that `systemctl --user status mimizuku` shows *active*. |
| Tailscale does not start after a system update | Restart the computer. |
| A transcription fails | Read the log with `tail -50 ~/mimizuku/data/worker.log`. |
| A YouTube video does not download | Update the downloader with `uv pip install --python ~/mimizuku/.venv -U yt-dlp yt-dlp-ejs`, and then press **Retry**. |
| A card shows **Queued** | Anki is closed. Open it on the computer, and the card is sent automatically. |

To restart Mimizuku, run `systemctl --user restart mimizuku`. To read its logs, run `journalctl --user -u mimizuku`.

## Credits and license

Mimizuku is licensed under **GPL-3.0**. The definition display reuses code from Hachidori, GameSentenceMiner, Hoshi Reader, and Yomitan (see `web/vendor/ATTRIBUTION.md`). The app icon is the [ミミズク illustration](https://www.irasutoya.com/2013/10/blog-post_6715.html) by いらすとや (Irasutoya), used under [its terms of use](https://www.irasutoya.com/p/terms.html); its copyright stays with the author. The design follows [Obi](https://github.com/equipedenuit/obi), shared with Terebi, Hitaru, and Fukidashi. The fonts are [Instrument Sans](https://github.com/Instrument/instrument-sans) and [Shippori Mincho](https://github.com/fontdasu/ShipporiMincho), both under the SIL Open Font License 1.1 (see `web/fonts`).
