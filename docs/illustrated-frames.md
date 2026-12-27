# Illustrated photo strip frames

The booth has three illustrated collections: Hong Kong café, Kawaii and Classic retro.
Selecting an illustrated frame switches to four-shot mode. The live mirror viewfinder uses the aspect ratio and artwork of the next photo
opening. Stickers and the timestamp are placed within a clear safe area derived
from its alpha mask, after the camera crop. The strip preview uses the same
composition, so the saved photo does not crop away overlays. After four captures, the gallery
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
- Drag a large timestamp and stickers to each edge of a rounded opening. Check
  that they stay visible in the live viewfinder and each saved shot.
- Simulate a failed frame image request, restore it, and select the same frame
  again. Confirm that it loads.
- Verify the pudding openings have no cloudy haze, the Squishy friends openings
  have no pale edge debris, and Strawberry milk has no unused side margins.
- Save the resulting gallery image and check the downloaded PNG.
- Switch back to a simple border and capture both a single photo and a strip.
