# Squishin Snapshots

A Y2K-inspired kawaii browser photo booth built with React, TypeScript and Vite.

## Run it

You need Node.js 20 or newer.

```sh
npm install
npm run dev
```

Open the address it prints and allow camera access. `npm run typecheck` checks the types, `npm run build` checks them and makes a production build in `dist`, and `npm run preview` serves it.

## Camera

Browsers only allow the camera on `https://` pages or on `localhost`, so opening the dev server from a phone by its network address will not work without https.

## Good to know

- Photos stay in the browser session and are never uploaded. Refreshing the page clears them, so save the ones you like.
- GIFs, draggable stickers and saved galleries are not included yet.
