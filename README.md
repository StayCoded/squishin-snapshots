# Squishin Snapshots

A Y2K-inspired kawaii browser photo booth built with React, TypeScript and Vite.

## Run it

You need Node.js 20 or newer.

```sh
npm install
npm run dev
```

Open the address it prints and allow camera access. `npm run typecheck` checks the types, `npm run build` checks them and makes a production build in `dist`, and `npm run preview` serves it.

## Put it online

Every push to `main` is built and published to GitHub Pages at https://staycoded.github.io/squishin-snapshots/. Pull requests are only built, to check that nothing is broken. This needs Settings > Pages > Source set to "GitHub Actions".

## Camera

Browsers only allow the camera on `https://` pages or on `localhost`, so opening the dev server from a phone by its network address will not work without https.

## Good to know

- Photos stay in the browser session and are never uploaded. Refreshing the page clears them, so save the ones you like.
- GIFs, draggable stickers and saved galleries are not included yet.

## Squish Together (multiplayer beta)

See [the setup and two-device testing guide](docs/squish-together-setup.md).
Multiplayer is opt-in and remains disabled until Supabase is configured;
solo photography requires no backend. To try it in two windows on one computer
without Supabase, run `npm run dev:together`.
