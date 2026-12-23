# Contributing to Clerk

Thanks for helping. Small, focused pull requests get merged fastest. For anything large, open an issue first so we can agree on the approach.

## Set up

You need Node 22.13 or later (the Worker tests use `node:sqlite`), `ffmpeg` and Python 3.

```bash
git clone https://github.com/HarshilShukla05/clerk.git && cd clerk
npm ci
(cd cloud && npm ci)
```

## Run the checks

CI runs the same commands on every pull request. They need no accounts, keys or network access to video sites.

```bash
npm test                                      # local server, fetch node and job (builds first)
(cd cloud && npm run check && npm test)       # Worker: types and unit tests
python3 -B scripts/test_local_whisper.py      # Whisper helper
```

To run the whole service on your machine with fake sign-in and a fake node, see [Test locally](cloud/README.md#test-locally).

## Pull requests

- Add or update a test when you change behavior.
- Say what changed for the user, and how you tested it.
- Don't commit secrets, cookies files, or transcripts of other people's videos.
- By contributing, you agree that your work is released under the [MIT license](LICENSE).

## What we will not merge

Clerk reads public videos. We won't merge code that logs in to platforms for the hosted service, gets around private accounts, paywalls or rate limits, or rotates addresses to avoid blocks.

## A site stopped working?

Sites change often. Update yt-dlp first (`yt-dlp -U`). If it still fails, run the same link through `yt-dlp` directly: if that fails too, the fix belongs in [yt-dlp](https://github.com/yt-dlp/yt-dlp/issues).
