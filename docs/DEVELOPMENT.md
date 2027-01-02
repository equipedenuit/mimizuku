# Notes for developers

Small things that are easy to get wrong when changing the app.

- **Bump the cache version.** CSS and JS files are loaded as `style.css?v=N` and `app.js?v=N` in `web/index.html`. Increase `N` after every change, otherwise phones keep the old file.
- **The Android app is optional** (`android/`). The web app, added to the home screen from the browser, stays the main way to use Mimizuku on every phone, so each feature must work there first. The Android app is a small WebView shell around the same page, so a change in `web/` needs no new APK. It exists because Chrome gives installed web apps fixed bar colors. `web/app.js` (“Android app”) talks to it: margins of the system bars, back gesture, media notification. Put the server address in `android/server-url`, run `android/build.sh`, and open `/mimizuku.apk` on the phone. It needs a JDK in `~/Android/jdk` and the SDK in `~/Android/Sdk` (platform 36, build tools 36.0.0). Each build is numbered from the commit count. Files in `android/personal/res/` replace or add to `android/res/` and stay out of the repository.
- **Keep `~/.local/share/mimizuku/`**: it holds the signing key. Without it, an update cannot be installed over the current app.
- **Listening positions** are kept on the device and on the server (`positions` table); the latest one is used.
- **The web app is full screen on Android** (`display` in the manifest). In `standalone`, Android fills the gesture bar with the one color of the manifest, which cannot follow the light and dark modes. The installed app reads the manifest at installation: after a change, increase `?v=N` on its link in `web/index.html` and install the app again. The strip around the camera keeps a color that Android takes from the wallpaper. Only `requestFullscreen` lets the page draw there, but Chrome then shows a message over the player controls each time, so it is not used.
- **The app opens from a cache.** `web/sw.js` (a service worker) serves the page, scripts, styles and icons at once and refreshes them in the background, so a change shows on the second launch. The library and the first episodes of each list are also kept in `localStorage` (`libCache`, `epCache:<id>`) and refreshed after they are shown. This matters on Android, where Tailscale can take a few seconds to reach the PC.
- **Pages check that they are still wanted.** After waiting for the server, a page compares `run` with `routeRun` (and a lookup with `sheet.run`) and stops if the user has moved on. Do the same in a new page, or it appears under the next one.
- **Never block the event loop.** In an `async def` endpoint, slow work (translation, Anki, ffmpeg, yt-dlp) goes through `run_in_threadpool`. Otherwise the whole app waits for it.
- **Transcripts are cached by the phone** under `?v=<transcribed_at>`, so a new transcription must change that date.
- **Long transcripts are kept light**: a line is split into word spans only once it is played, and icons are copied with `iconNode` instead of parsed again for each line.
- **Restart after Python changes:** `systemctl --user restart mimizuku` (or stop and start `./run-server.sh`).
- **iPhone home-screen apps only read the name, icon and status-bar style when they are added.** To see a change to those, delete the icon and add it again from Safari.
- **The page itself never scrolls; `#view` does.** If the whole page scrolls, some browsers (DuckDuckGo) shrink their toolbar and the page slides under the clock.
- **Safari on iOS 26 blurs a band under the clock.** On iOS only (`@supports (-webkit-touch-callout: none)`), the top bar is pushed below it (`safe-top + 26px` in `style.css`) so the title is not smeared.
- **Android** installs the app from Chrome (menu, Add to Home screen, Install). It uses the `maskable` icons in the manifest, where the owl is shrunk to stay inside the round crop.
- **Word pronunciations** come from the "Local Audio Server for Yomichan" Anki add-on (`127.0.0.1:5050`). Files are often Opus, so they are converted to MP3 for AnkiMobile.
- If your Tailscale network name changes, run `tailscale serve reset` and then `tailscale serve --bg 8780` again.
- **The worker keeps old code** until it idles out. After changing `app/worker.py`, `app/mai.py` or `app/feeds.py`, stop it: `pgrep -f '^.*/\.venv/bin/python -W ignore -m app[.]worker' | xargs -r kill` (the `[.]` keeps `pgrep` from matching its own shell).
- **YouTube needs a JavaScript runtime.** yt-dlp uses `deno` and `yt-dlp-ejs` from the venv; `run-server.sh` and `run-worker.sh` put `.venv/bin` on `PATH`. Titles are requested in Japanese (`extractor_args youtube lang ja`), otherwise YouTube may send English auto-translations.
- **Dictionary colors belong to the dictionary, not to its position.** A new dictionary gets the next free color from `DICT_COLORS` (`app/db.py`) the first time it is seen, stored in the `dict_colors` setting.
- **Dictionary text sizes are normalized in the browser** (`normalizeSizes` in `app.js`): enlargements are capped at 1em, then each dictionary's main text is measured and scaled to 16 px, ignoring examples, tags and furigana.
- **Secrets stay on the server.** `anki_key` and `openrouter_key` are returned as `"set"` by `GET /api/settings`, never in clear.
- **UI text follows the KDE guidelines** ([Text and labels](https://develop.kde.org/hig/text_and_labels/), [English usage](https://l10n.kde.org/docs/doc-primer/guidelines-english-usage.html)): Title Case for buttons and page titles, sentence case for notifications and messages, no contractions, no “you” in the interface. Icon-only buttons get their label as a tooltip through `iconBtn`, and `setLabel` keeps both in sync.
- **Visual rules** (the Covers section at the end of `style.css`): Instrument Sans for Latin text and the system Japanese font for Japanese; white neutral surfaces; burnt orange (`--accent`) for the key action (Play), small marks, and data, and its apricot tint (`--container` with `--on-container`) for selected and active states; text contrast of at least 4.5:1; 44 px touch targets; Japanese text marked `lang="ja"`; no emoji or glyph icons, no all-caps labels, no “a · b · c” metadata (`metaParts`).
- **Navigation bar** (`NAV` and `updateNav` in `app.js`): Library, Search, Favorites, and Statistics. It sits at the bottom on a phone and on the left from 900 px wide, and it is hidden in the player. Pages in it use `pageHeader` (large title, no Back button); other pages use `settingsHeader`.
- **Computer screens**: from 900 px wide, the dictionary is a side panel and the top bar lines up with the page; from 1000 px, the video player puts the video on the left and the transcript on the right. Player shortcuts are set up in `playerPage` (`withKey`).
- **Mikan data is read-only.** `app/mikan.py` copies the extension's LevelDB files to a temporary folder before reading them; never write to them.

## Project structure

| Part | Role |
|---|---|
| `app/server.py` | FastAPI server on `127.0.0.1:8780`: API, static files, feed refresh every 6 hours, starts the worker. |
| `app/db.py` | SQLite schema (`data/podcasts.db`) and settings with their defaults (`SETTING_DEFAULTS`). |
| `app/worker.py` | Separate process: downloads queued episodes (YouTube as 1080p H.264 + AAC MP4) and transcribes them with Whisper large-v3 on the GPU, or with MAI-Transcribe-2 when the engine setting is `mai`. Exits after 3 idle minutes to free the GPU. |
| `app/mai.py` | MAI-Transcribe-2 through OpenRouter: one request per file, lines rebuilt from per-character timestamps. |
| `app/feeds.py` | RSS parsing, Spotify / Apple link resolution, single YouTube videos (`youtube:videos` list) and playlists (`youtube:playlist:<id>`). Nothing YouTube is transcribed until you press Transcribe. |
| `app/audiobooks.py` | Audiobook import: resumable upload in parts (`data/uploads/`), chapters from the file's own marks or from one file each, files without chapters cut at silences about every 30 minutes. A book is a podcast row with the feed `audiobook:<id>`. |
| `app/ytbrowse.py` | In-app YouTube search and channel pages (yt-dlp flat extraction, 10-minute cache). |
| `app/dictionary.py` | Yomitan dictionary import and lookup, with Sudachi for dictionary forms. |
| `app/anki.py` | Notes through AnkiConnect, per-source deck / note type / field markers (`{expression}`, `{sentence-audio}`, `{picture}`…), "already in Anki" check, sentence clips and video frames cut with ffmpeg, queue while Anki is closed. |
| `app/translate.py` | On-demand line translation and line breakdown (chunks, grammar, spoken-Japanese notes) through OpenRouter (default model Claude Haiku, reasoning off). Translations are cached in the `translations` table. |
| `app/favorites.py` | Favorite lines: each keeps its own audio clip (and video frame) in `data/favorites/`, its context lines and titles, so it stays playable, translatable and usable for Anki after its episode is deleted. |
| `app/stats.py` | Immersion tracker: listening time (`activity`), lookups and cards; `period()` serves one week, month, or year with its bars for the statistics screen. |
| `app/mikan.py` | Imports YouTube watch time from the Mikan browser extension (minimal LevelDB reader). |
| `web/` | The phone app (plain HTML, CSS and JavaScript, no build step). `glossary.css` renders Yomitan structured content. |
| `android/` | The optional Android app: `MainActivity` (page, bars, back gesture), `MediaService` (lock screen and headphone controls), and `build.sh` (no Gradle). |
| `deploy/mimizuku.service` | systemd user unit that starts the server at boot. |

- **Preview instance**: `MIMIZUKU_PREVIEW=1` starts a server without the Anki queue and feed refresh, so a second copy of the app (another branch on another port) can share the data safely.
