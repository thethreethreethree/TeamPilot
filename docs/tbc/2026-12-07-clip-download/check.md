# CHECK - Managers download a marked clip as an MP3, cut on the server

## Commands

```
npx vitest run download route (12), clipDownload.test.ts, src/lib/audio (cutClip with the real ffmpeg: webm and m4a cut to 7.5 s within 0.3 s; past-the-end, missing input, size and time bounds, unstartable binary; packaging test): exit 0. Manual: ffmpeg over HTTP with a range-capable server, both formats ~90 KB for 7.5 s. next build with linux-x64 unpacked locally: download route traced 19,630 files with spawn called by name (turbopackIgnore did not help), 149 with Reflect.get, linux-x64 ffmpeg included under the '*' key ('[id]' key matched nothing). Mutations after an unmodified baseline passed, 10 killed: overlap ignored, restores ignored, whole-call trim ignored, edge-touch counted, no max, headers back, empty output accepted, exit code ignored, clip audit dropped, spawn called by name. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

Three defects found and fixed before shipping, each by running the real thing: (1) an MP3 cut past the end of the recording was a 52-byte header with no audio and passed as success; (2) spawn of a non-literal program made the route's function the whole repository; (3) the include key '/api/coach/remote/[id]/download' is a glob where [id] is a character class, so the binary was never included.

No findings left open at build time.
