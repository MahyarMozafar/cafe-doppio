# Progress

## 2026-12-23 (Mac mini)

**Step 1, the small demo, is done.** Next: choose between depth photos and real 3D.

Done:

- Street and café photos in 8k and 4k, with depth maps
- Demo page with three modes: flat photo, photo with depth, 3D room
- Rain, and a wet window that hides the change from street to café

Learned:

- On the street we can walk about 5 m before edges stretch, in the café about 2 m.
- Smoothing the depth on flat walls keeps windows and doors straight.

Not done yet:

- Test on a real iPhone and a real Samsung
- Choose the final photos (street, café, 6 menu items)
- The real website

On a new Mac, `npm install` and `npm run dev` are enough. The original photos and the
depth model are only needed to rebuild the images (see `CREDITS.md`).
