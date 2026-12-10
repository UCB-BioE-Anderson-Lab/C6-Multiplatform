# C6 badge

The C6 logo is a plasmid ring with one fragment cut out and displaced outward, with C6 set inside it. Chris chose it on 2026-12-10.

| file | use |
|---|---|
| `c6-badge.svg` | the logo: white on a blue #004373 square |
| `c6-badge-white.svg` | white, transparent background, for blue or dark grounds |
| `c6-badge-blue.svg` | blue #004373, transparent background, for white grounds |
| `c6-badge-512.png` to `c6-badge-32.png` | raster copies of `c6-badge.svg` for icons, avatars and favicons |

The letters are outlines from Futura Medium, so the SVGs need no font installed.

To regenerate: `final.py` draws the badge (it imports `mark.py` and `mark2.py` for the ring geometry and needs `fonttools`). Every dimension is a parameter: ring thickness, the fragment's angle and displacement, the gap width, and the size of C6 inside the ring.
