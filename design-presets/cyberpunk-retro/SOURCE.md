# Cyberpunk Retro landscape source

Original procedural triangulated mountains and broad valleys. Sky and terrain faces are pure RGB0 black; only cyan/violet/magenta wireframes show. Sparse nearby crest segments have faint baked bloom. No stars, atmospheric fill, live tint, filter or runtime canvas.

The camera travels forward through periodic terrain for16seconds. The virtual endpoint exactly equals frame0 and the duplicate endpoint is omitted. Source dimensions540x960 at24FPS; UI remains1080x1920. Video is H264High4.0,8-bit4:2:0,limitedBT709,noaudio,384frames. Independent full decode, source seam and populated dashboard checks passed.

`render-scene.js` and `render.mjs` reproduce the background using the existing Playwright and FFmpeg executables; render writes the files in this preset folder. Public runtime copies live under `public/media`. The previous city revision is preserved in `revisions/city-v1.zip`.

Video SHA256: `58d2f553c0e6870cb5c3c4b9d77522c0262a5c2e11438462bfe851e70e591314`.
Poster SHA256: `36014fd84afcc933064933c9183a55cb99ced2fd6d408e028636dcf016592cdb`.

Native performance is qualified in the runtime deployment record, separately from offline media checks.
