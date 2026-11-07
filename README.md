# Mimizuku 🦉

Lecteur de podcasts japonais pour iPhone, servi par le PC : transcription locale avec Whisper, texte synchronisé mot à mot, dictionnaire au toucher façon Yomitan, et création de cartes Anki avec l'extrait audio.

Gratuit et entièrement local : aucun service payant, le GPU du PC remplace les serveurs. Projet personnel, partagé tel quel pour qui veut le reproduire.

## Prérequis

- Linux avec une carte **NVIDIA** (testé avec une RTX 5080, CUDA 12.8). Whisper large-v3 en float16 occupe environ 5 Go de VRAM, uniquement pendant une transcription.
- **ffmpeg**, **Python 3.11** et [uv](https://docs.astral.sh/uv/).
- **Anki** sur le PC, avec les add-ons **AnkiConnect** et *Local Audio Server for Yomichan* (prononciation des mots), et le type de note **[Lapis](https://github.com/donkuri/lapis)**.
- Des **dictionnaires au format Yomitan** (`.zip`), à importer soi-même depuis les réglages de l'appli. Aucun n'est fourni.
- **[Tailscale](https://tailscale.com/)** sur le PC et le téléphone pour un accès à distance en HTTPS, sans rien ouvrir sur internet.

## Installation

```bash
git clone https://github.com/<toi>/mimizuku ~/mimizuku && cd ~/mimizuku
uv venv --python 3.11 .venv
uv pip install --python .venv torch --index-url https://download.pytorch.org/whl/cu128
uv pip install --python .venv -r requirements.txt
./run-server.sh            # http://127.0.0.1:8780
```

Le modèle Whisper est téléchargé à la première transcription. Comme `run-worker.sh` fonctionne hors ligne (`HF_HUB_OFFLINE=1`), lancer une première fois `HF_HUB_OFFLINE=0 ./run-worker.sh` pour le récupérer.

**Démarrage automatique** : voir `deploy/mimizuku.service`.

**Accès depuis le téléphone** : `tailscale serve --bg 8780`, puis ouvrir `https://<nom-du-pc>.<ton-tailnet>.ts.net/`. La première fois, Tailscale demande d'activer HTTPS sur le tailnet. Sur iPhone, l'appli s'installe depuis Safari (**Partager → Sur l'écran d'accueil**).

## Utilisation

- **Ajouter un podcast** : coller un lien Spotify, Apple Podcasts ou RSS. Spotify n'expose pas de RSS : l'appli retrouve le flux public du podcast.
- **Transcrire** : bouton par épisode. Un épisode de 15 min prend environ 30 s.
- **Lecteur** : surlignage mot à mot, phrase précédente ou suivante, répétition d'une phrase en boucle, vitesse, position mémorisée, commandes sur l'écran verrouillé.
- **Dictionnaire** : toucher un mot. Les formes conjuguées sont reconnues grâce à Sudachi. On ferme le panneau en le glissant vers le bas.
- **Réglages des dictionnaires** (repris de Hoshi Reader) : ordre, activation, suppression, import d'un `.zip` Yomitan depuis l'iPhone.
- **+ Anki** : crée une note dans le deck « Podcasts ».

## Architecture

| Élément | Rôle |
|---|---|
| `app/server.py` | Serveur FastAPI léger (sans GPU) sur `127.0.0.1:8780`. API, fichiers statiques, rafraîchissement des flux toutes les 6 h |
| `app/worker.py` | Transcription Whisper **large-v3** sur le GPU (faster-whisper). Lancé à la demande par le serveur, il **s'arrête seul après 3 min sans travail** pour libérer le GPU (variable `WORKER_IDLE_EXIT_S`) |
| `app/feeds.py` | Lecture des flux RSS et résolution des liens Spotify et Apple |
| `app/dictionary.py` | Dictionnaires Yomitan importés dans `data/dictionaries.db`, et recherche avec désinflexion par Sudachi |
| `app/anki.py` | Notes Lapis via AnkiConnect, avec une file d'attente si Anki est fermé (nouvel essai toutes les 60 s) |
| `web/` | Appli web (HTML/CSS/JS sans framework). Le rendu des définitions réutilise le moteur et le CSS de Hachidori (`web/vendor`, `glossary.css`) |
| `data/` | Bases SQLite, audio des épisodes, transcriptions, zips de dictionnaires, `worker.log` |

## Lancement et services

- **Démarrage automatique** : service utilisateur systemd (modèle dans `deploy/mimizuku.service`). Avec le *linger* (`loginctl enable-linger`), il démarre avec le PC, même sans session ouverte.
  ```
  systemctl --user status mimizuku
  systemctl --user restart mimizuku      # après une modification du code Python
  journalctl --user -u mimizuku
  ```
- Lancement manuel possible avec `./run-server.sh`. `./run-worker.sh` est appelé par le serveur et met les bibliothèques cuBLAS/cuDNN de pip dans `LD_LIBRARY_PATH`.
- **Tailscale** : `tailscale serve --bg 8780` publie le serveur en HTTPS sur le tailnet uniquement (pas de Funnel). La configuration persiste après un redémarrage. Si le nom du tailnet change, lancer `tailscale serve reset`, puis `tailscale serve --bg 8780`.

## Anki

- Type de note **Lapis**, deck **Podcasts**, étiquette `Podcasts`.
- Champs remplis : `Expression`, `ExpressionReading`, `ExpressionFurigana`, `ExpressionAudio` (prononciation du mot), `Sentence` (mot en gras), `SentenceAudio` (extrait de la phrase découpé par ffmpeg), `Glossary` (définitions de tous les dictionnaires actifs), `IsWordAndSentenceCard = Y`, `MiscInfo` (podcast, épisode et horodatage).
- **Prononciation du mot** : fournie par l'add-on Anki *Local Audio Server for Yomichan* (`127.0.0.1:5050`), qui doit être **activé**. Les sources Opus sont converties en MP3 pour AnkiMobile.
- Anki doit être ouvert sur le PC pour l'envoi. Ensuite, synchroniser pour retrouver les cartes sur l'iPhone.

## Particularités iOS (à garder en tête)

- **Bande floue en haut sous iOS 26** : Safari floute la zone sous l'heure. Pour qu'elle ne touche pas le titre, la barre du haut est poussée sous cette zone (`padding-top: max(10px, safe-top + 26px)` dans `style.css`).
- Le document ne défile jamais : c'est `#view` qui défile. Sinon, DuckDuckGo réduit sa barre d'outils et la page glisse sous la barre d'état.
- **Cache** : les CSS et JS sont référencés avec `?v=N` dans `index.html`. Il faut **incrémenter N** à chaque modification, sinon l'iPhone garde l'ancienne version.
- Le nom, l'icône et le style de barre d'état ne sont relus par iOS qu'à l'ajout sur l'écran d'accueil : il faut supprimer l'icône puis la rajouter.

## Licence

GPL-3.0 (voir `LICENSE`). L'affichage des définitions reprend le moteur de rendu de Hachidori, lui-même issu de GameSentenceMiner, Hoshi Reader et Yomitan (GPL-3.0-or-later ; détails dans `web/vendor/ATTRIBUTION.md`).

## Icône

Hibou **OpenMoji** (U+1F989), recoloré en brun sur fond abricot, sous licence CC BY-SA 4.0 (voir `web/icons/CREDITS.txt`). 
