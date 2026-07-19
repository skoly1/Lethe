# Lethe Build Week demo

This Remotion project produces the narrated OpenAI Build Week demo for Lethe.
It combines privacy-safe sample-journal screenshots, the two Lethe presence
states and a concise explanation of the Brain, the local-first architecture,
Codex and GPT-5.6.

## Render

```bash
npm install
npm run render
```

The MP4 is written to
`../docs/submission/lethe-build-week.mp4`. Generate the matching YouTube cover
with:

```bash
npm run still
```

The voiceover script is in [`narration.txt`](narration.txt). The checked-in MP3
was generated from that script with the macOS Samantha voice and can be
replaced with a human recording without changing the composition timing.

## Output specification

- 1920 × 1080
- 30 fps
- H.264 video with AAC narration
- 2 minutes 15 seconds
- no background music or third-party footage
