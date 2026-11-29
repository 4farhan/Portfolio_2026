# Farhan's portfolio

Static portfolio for farhans.me. The original white theme, layout, project hover
images, and signature are retained.

## Local preview

```sh
npm ci
npm run build
npm run dev
```

Open http://127.0.0.1:4173. The checked-in `js/leaves.js` bundle lets the existing
static host serve the site without a runtime dependency on a CDN or Node.js.
Rebuild after editing the leaf source. The build also packages the page, styles,
scripts, and images into `public/`, which Vercel serves using the
configuration in `vercel.json`. This generated folder is ignored by Git.

## Effects

- `js/src/leaf-model.js` builds two folded 3D leaf shapes (a serrated beech-like
  blade and a heart-shaped linden-like one) with a gentle fold, a darker reverse,
  stem, midrib and side veins.
- `js/src/leaves.js` lights and drops autumn-colored copies of those models with
  a perspective camera. Each leaf rocks side to side as it falls, carried by a
  slow shared breeze; nearer leaves are larger and fall a little faster.
- `js/vendor/ascii.js` turns the render into colored ASCII on white. Each
  text-shaped cell samples six regions; along edges it picks the glyph whose
  ink layout best matches (after Alex Harri's "ASCII characters are not
  pixels"), and inside a leaf it shades with a brightness ramp so lit faces
  read dense. A soft cast shadow sits under each leaf. Adapted from isladjan's
  ASCII effect; attribution and the MIT license are in `THIRD_PARTY_LICENSES.md`.
- The leaf canvas is softened behind the text column so content stays readable,
  and ignores the pointer so it never blocks clicks.

Project cards show their image on hover and link out to Devpost and GitHub.
The page content rises in on load.

Leaves hold still and the load-in is skipped when reduced motion is enabled.
Hidden tabs pause the leaf animation. A software renderer projects the same
models if WebGL cannot be created.
