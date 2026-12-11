# ApaceProject.github.io

> **Join the Discord: https://discord.gg/5K8HJukMSX** — questions, setup help, and news from the community.

This repo hosts the source of the **Apace landing page**, served at **https://ApaceProject.github.io**.

[Apace](https://github.com/ApaceProject/Apace) is the easiest and fastest way to play Minecraft Earth™ again — a community-made replacement server and client patcher. Mojang switched the game's official servers off in June 2021, so the original app can no longer connect to anything — Apace lets you run your own server (in Docker, on a Raspberry Pi, or on an Android phone with the [mobile launcher](https://github.com/ApaceProject/Apace-Launcher)) and patch the original Android/iOS app to connect to it instead.

This site is the project's static showcase: plain `index.html` + `style.css` (no build tooling, no frameworks), styled after the Apace launcher panel's dark Minecraft theme.

## Two branches, two sites

| Branch | Published at | What it is |
| --- | --- | --- |
| `main` | https://apaceproject.github.io/ | The stable site — what the public sees. |
| `dev`  | https://apaceproject.github.io/dev/ | The **dev preview** — work-in-progress pages. |

GitHub Pages serves `main` at the root, so the dev preview works by keeping a copy of the `dev` branch in `main`&rsquo;s `dev/` folder. That copy is published automatically: **every push to `dev` runs `.github/workflows/sync-dev.yml`**, which rsyncs the dev site (minus `.github/`) into `main`&rsquo;s `dev/` folder and pushes. Pages then rebuilds and `/dev` is live within a minute or two. Never edit `main`&rsquo;s `dev/` folder by hand — edit the `dev` branch and push.

What currently lives only on `dev`:

- A **dev preview strip** on every page, so nobody mistakes `/dev` for the stable site.
- The **featured mod page** — `mod.html`, the Apace Creator Mod with tabs (Overview / Adventures — the Adventure Builder button and the reward-chest documentation live there — / Documentation / What's new). The Trigger Builder is deliberately its own subpage (`trigger-builder.html`, reskinned with the site stylesheet, wearing the mod's own icon), not a card in a scrolling panel.
- **Live progress pulled from the dev READMEs**: `features.js` on `dev` fetches the feature table from the Apace **`dev`** branch README first (main is the fallback), and the What's new tab on `mod.html` fetches the Creator Mod README's *What's new* section at runtime.

## Contributing to the site

Edit `index.html` / `style.css` / `mod.html` directly — everything is hand-written static files. Branding, fonts and the hero banner are hot-linked from the [Apace repo](https://github.com/ApaceProject/Apace) via `raw.githubusercontent.com`; the panel screenshots shown on the page are checked into `assets/`. There is nothing to build or sync.

Work on new pages on the `dev` branch, then merge to `main` when a page is stable — `/dev` is the preview for exactly that.

## Links

- Site: https://ApaceProject.github.io · dev preview: https://apaceproject.github.io/dev/
- Featured mod: [Apace Creator Mod](https://github.com/ApaceProject/Apace-Creator-Mod) (mod page: `mod.html` · Trigger Builder: `trigger-builder.html`, both on `/dev`)
- Main project: https://github.com/ApaceProject/Apace
- Mobile launcher: https://github.com/ApaceProject/Apace-Launcher
- Discord: https://discord.gg/5K8HJukMSX
