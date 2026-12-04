# ACU Skins

A browser editor for Supreme Commander: Forged Alliance (FAF) commander skins.
Pick a preset (bunny costume, santa, camo, chrome...) or build your own with
colour layers, procedural patterns, decals, hand painting and add-on parts
(hats, ears, horns, wings, your own 3D models). The result is one
`skins.scd` file that goes into the game's `gamedata` folder.

Everything runs client-side. The site never hosts or uploads game files: it
reads the ACU meshes and textures from the user's own `units.scd` (picked
with a normal file input) and keeps just the ACU files from it (about 20 MB)
in IndexedDB, so later visits open without picking anything.

Chrome does not let websites open or write folders under `C:\Program Files`
or `C:\Program Files (x86)`, which is where Steam installs the game by
default. So installing is a download plus a manual copy; writing skins.scd
directly is offered for Steam libraries elsewhere.

## How it works in the game

- FAF mounts the whitelisted archives in `gamedata` in folder order and the
  first file found wins. The stock `skins.scd` (271 bytes, only an empty
  `skins/` folder) is mounted before `units.scd`, so files inside a replaced
  `skins.scd` override the stock ACU files.
- FAF mounts its own `units.nx2` before all of those, so the few ACU files FAF
  ships itself cannot be replaced (`src/lib/faf.ts`): the Seraphim mesh, the
  Cybran SpecTeam and the Aeon far-model SpecTeam. Where that applies the
  skin keeps the stock UV layout so FAF's file lines up, leaves those files
  out of `skins.scd`, and the editor says what is limited (no parts on
  Seraphim; finishes and team colour areas fixed on the Cybran close-up). The
  page downloads FAF's copies from FAF's GitHub for an exact preview.
- Only textures and added geometry change. The skeleton (bones, rest pose,
  weighted bone count) and every stock vertex stay byte-identical, so the
  simulation is unaffected and nothing desyncs. Hitboxes come from the unit
  blueprint and do not change.
- Textures use a unique 2x layout: the stock atlas stays in one quadrant at
  native resolution, islands that the stock atlas shares (left/right limbs,
  upgrade parts) get their own copy, and added parts get tiles in the free
  space. Output is DXT5 with full mip chains.
- Added parts are rigidly bound to existing bones, so they follow every
  animation. Parts on upgrade bones only show with that upgrade; parts are
  dropped on the far LOD when the far mesh lacks the bone.
- Skins are local: the player sees them on every ACU of that faction,
  including enemies'. The editor keeps team colour areas by default so
  players stay recognisable.
- The preview uses a GLSL port of FAF's high-fidelity unit shaders
  (`PBR_UEF`, `PBR_Aeon`, `PBR_Cybran`, `PBR_Seraphim`), and colours are
  solved per faction so what you pick is what the shader shows. The Seraphim
  shader ignores most of the albedo colour; the editor says so.

## Deploy (Dockhand / docker compose)

```
docker compose up -d --build
```

`docker-compose.yml` builds straight from this GitHub repo, so it can be
pasted into Dockhand as a stack without cloning. The container serves the
static site on port 80, mapped to 8093. In Nginx Proxy Manager add a proxy
host `acu.doodlepros.com` -> `http://<docker-host>:8093` with SSL. No
volumes, no environment variables, no backend.

To update after a push: rebuild without cache (`docker compose build
--no-cache && docker compose up -d`, or redeploy with rebuild in Dockhand),
then hard-refresh the page.

## Develop

```
npm install
npm run dev        # http://localhost:5173
npm run typecheck
npm test           # needs tests/fixtures/units_subset.scd (ACU files from units.scd, not committed)
```

## Layout

- `src/lib` - file formats (zip, DDS, SCM, SCA), ACU facts, layout, baking, shading model, patterns, presets
- `src/lib/parts` - procedural part library, anchors, placement and unwrap
- `src/worker` - background worker that bakes previews and builds `skins.scd`
- `src/viewer` - three.js viewport with the FAF shader port
- `src/ui` - React interface

Disclaimer: This site was made by AI.
