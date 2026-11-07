# Notes for developers

Small things that are easy to get wrong when changing the app.

- **Bump the cache version.** CSS and JS files are loaded as `style.css?v=N` and `app.js?v=N` in `web/index.html`. Increase `N` after every change, otherwise phones keep the old file.
- **Restart after Python changes:** `systemctl --user restart mimizuku` (or stop and start `./run-server.sh`).
- **iPhone home-screen apps only read the name, icon and status-bar style when they are added.** To see a change to those, delete the icon and add it again from Safari.
- **The page itself never scrolls; `#view` does.** If the whole page scrolls, some browsers (DuckDuckGo) shrink their toolbar and the page slides under the clock.
- **Safari on iOS 26 blurs a band under the clock.** The top bar is pushed below it (`padding-top: max(10px, safe-top + 26px)` in `style.css`) so the title isn't smeared.
- **Word pronunciations** come from the "Local Audio Server for Yomichan" Anki add-on (`127.0.0.1:5050`). Files are often Opus, so they are converted to MP3 for AnkiMobile.
- If your Tailscale network name changes, run `tailscale serve reset` and then `tailscale serve --bg 8780` again.
