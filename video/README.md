# ClubRoster Demo Video (Remotion)

Programmatic 1080p demo video built with [Remotion](https://www.remotion.dev/) so it stays easy to tweak and re-render whenever ClubRoster's UI or features evolve.

## Quick Start

```bash
cd video
npm install

# Interactive live preview in Remotion Studio
npm run studio

# Render 1080p MP4 -> video/out/clubroster-demo.mp4
npm run render

# Optional compact GIF preview -> video/out/clubroster-demo.gif
npm run render:gif
```

## Embedding in GitHub `README.md`

To embed the MP4 in GitHub without bloating Git history:
1. Run `npm run render` to generate `video/out/clubroster-demo.mp4`.
2. Drag and drop `clubroster-demo.mp4` into any GitHub Issue or PR comment box on `28raining/clubroster`.
3. Copy the uploaded `https://github.com/user-attachments/assets/...` URL GitHub generates and paste it on its own line in `README.md` — GitHub renders it as a native inline video player automatically.
