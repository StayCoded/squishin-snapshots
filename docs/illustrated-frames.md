# Illustrated photo strip frames

The booth has three illustrated collections: Hong Kong café, Kawaii and Classic retro.
Selecting an illustrated frame switches to four-shot mode. The viewfinder remains
a normal mirror camera for arranging stickers and the timestamp; the strip preview
shows the crop inside the next photo opening. After four captures, the gallery
contains one downloadable PNG with all four photos and the original artwork.

Simple borders and single-photo mode remain available. Selecting Single snap
returns to the simple per-photo border.

## Adding your own drawings

1. Export a PNG or WebP with four transparent photo openings. Keep the artwork
   above the openings, including decorations that overlap their edges.
2. Add the image to `src/assets/frames/`. The existing art is the original
   illustrated collection created for Squishin Snapshots, encoded as WebP.
3. Import it in `src/illustratedFrames.ts`.
4. Add a definition to `ILLUSTRATED_FRAMES` with a unique ID, display name,
   category and four `[x, y, width, height]` bounding boxes in the image's
   original pixel coordinates. Use photo order from top to bottom (left to
   right within each row for grids). Allow a few pixels of overlap beyond the
   opening so the artwork covers the photo edge.
5. Prefer real transparency for new art. `whiteWindows` is a compatibility
   option for existing illustrations with neutral placeholders, not a
   requirement for new drawings.

## Manual smoke test

- Start the booth on localhost or HTTPS and allow camera access.
- Select an illustrated frame. Confirm the 4-shot mode is selected, and the
  live strip preview shows the camera inside the first photo opening.
- Try the Cha chaan teng layout, pineapple buns, pudding, a retro layout,
  and a 2×2 kawaii layout. Move a sticker or timestamp and change the filter.
- Capture four poses. Confirm photos fill the individual openings in sequence
  without covering the surrounding art.
- Save the resulting gallery image and check the downloaded PNG.
- Switch back to a simple border and capture both a single photo and a strip.
