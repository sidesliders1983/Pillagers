# Fjordside — World Prototype v0.2

**Fjordside** is a living Viking settlement simulation where families, generations, occupations, relationships and emergent stories shape a community beside a fjord. *Every life becomes a legend.*

The repository retains its original **Pillagers** name as a technical identifier; Fjordside is the player-facing game title. The prototype described below is an early technical slice, not the complete game.

A small Three.js Viking settlement beside a fjord. v0.2 implements [GitHub issue #1](https://github.com/sidesliders1983/Pillagers/issues/1): a visual identity pass with a muted Nordic palette, warmer fill light, softer shadows, feathered building platforms, organic ground variation, connected informal paths and small prop clusters. Native TypeScript, Vite and Three.js; no backend or gameplay framework.

## Run

Use Node.js 22.12+ (Node 24 recommended). Runtime assets are committed under `public/`; a fresh checkout does not need the original `Assets/` folder. Then:

```sh
npm install
npm run dev
```

Open `/fjord-play` at the local URL printed by Vite for the current game. `/` retains the earlier Fjord prototype.

The opt-in [soundscape foundation](docs/SOUNDSCAPE-228.md) uses one application audio
owner and the existing scene lifecycle. `/fjord-play?audioProof=1` exposes a labelled
synthetic signal proof through the normal Sound settings. The [#229 candidate pack](docs/qa/sound-assets-229/report.md)
has a private local audition and source/measurement ledger; its recordings are
kept outside Git pending source, listening and distribution acceptance. The actual
settlement mix now has an [opt-in local #230 review](docs/qa/settlement-soundscape-230/report.md)
using the actual game scene. General activation remains subject to listening and
publication acceptance.

For production:

```sh
npm run build
npm run preview
```

To distribute the playable campaign, run `pnpm run package:game`. The command produces
`artifacts/pillagers-game.zip` and an expanded static site in `artifacts/pillagers-game/`.
Serve the contents over HTTP at the origin root. Both `/` and `/fjord-play` open the campaign.
The game package includes both quality presets and all current and historical island recipes.
Standard house and camp textures use up to 512 pixels, with 256-pixel material maps.
Low uses up to 256 and 128 pixels respectively. The 26 textured native models in the Low character catalog use verified derivatives of up to 256 pixels before the browser decodes them. Low pines load 512-pixel maps and share the Standard pine geometry. Standard residents use their authored texture set. Both presets share the same rig and geometry. The build compares geometry byte-for-byte
and verifies the canonical SHA-256 for each reconstructed island before packaging.

The provided pnpm lockfile also supports `pnpm install`, `pnpm dev`, and `pnpm build`. Do not commit `Assets/` or `dist/`. All runtime publications under `public/` are versioned, including house manifests, prepared GLBs and the Terrain kit in `public/terrain/`.

`npm run validate:public` checks runtime manifests, hashes, GLB containers and external glTF resources. CI also uses `--tracked` to reject public files omitted from Git. This check needs no original source files.

To republish Terrain after editing its local sources, run `npm run assets:terrain -- /path/to/Assets/Terrain`. The publisher compares lossless Meshopt output with the existing Draco-compressed payload and keeps the smaller verified model without simplifying geometry. Its manifest records source/published hashes, sizes, triangle counts and bounds. Review and commit the resulting `public/terrain/` changes. Other authoring commands may still require local `Assets/` or an explicit source directory; they are not setup steps for collaborators.

## LAN / mobile testing

Connect your phone to the same Wi-Fi as this computer. For a LAN development server with live updates:

```sh
npm run dev:lan
```

For the built version:

```sh
npm run build
npm run preview:lan
```

Use `http://<computer-Wi-Fi-IP>:5175/` (development) or `http://<computer-Wi-Fi-IP>:4175/` (production preview). These servers bind to all interfaces; they run only while the process and computer remain active. Allow the selected TCP port through Windows Firewall for your local subnet if needed. No router port forwarding or public deployment is needed. This workstation has a narrow firewall helper at `scripts/enable-lan-firewall.ps1`; run it as administrator if access is blocked. It permits only the Node executable on Wi-Fi, from the local subnet, for TCP ports 4175/5175. To remove it later, run `Remove-NetFirewallRule -Name Pillagers-LAN-Preview` as administrator.

Mobile controls: tap a location to move the camera center there; swipe horizontally to rotate around that center, vertically to adjust the orbit elevation. Pinch fingers together to zoom out; spread them apart to zoom in. A pinch never turns into an accidental tap when one finger lifts. Mouse/keyboard controls remain available. Gesture settings and zoom/elevation limits live in `worldConfig.camera.touch`.

## Character Lab v0.4

Open `/character-lab` or use Character Lab in the world's ⋯ menu. The same route works in the LAN preview, including mobile. Derive sex with the Femininity ↔ Masculinity slider (50% is skipped); edit age, seed, five traits and six normalized heritage shares; preview the image-generated Universal Human and live occupation-fit scores. Pin a comparison to inspect one-trait changes or seed variation, and use DNA JSON to import, copy or export a character.

Personal names now derive deterministically from heritage, sex, local culture and seed. The dominant heritage automatically chooses the naming culture; reroll only the name while preserving appearance. Naming configuration travels with DNA JSON and pinned comparisons. See [Naming v0.2](docs/CHARACTER-NAMING-V02.md) for curated patterns, patronymics and the historical/art-direction boundaries.

The model is independent of Three.js. Physicality/Agility influence build, while Intelligence/Cunning affect tendencies and fit without changing facial anatomy. In Character Lab, Intelligence also reduces a seeded caricature weight deviation: low values allow an exaggerated belly or underweight; high values approach balanced body weight. Heritage uses overlapping illustrative art probabilities. The ten world residents use the same DNA generator and phenotype mannequins. The Lab has one shared child/teen/adult/elder rig with continuous masculinity, height, physicality/agility and seed variation, three LODs, Idle/Walk/Run and exaggerated muscle, breast and rounded hanging belly forms with damped belly/breast secondary motion, a 1.60m maximum height, and progressive slouch after 50. Hands have one bone each and attachment sockets, without finger rigging. See [Universal Human pipeline and validation](docs/UNIVERSAL-HUMAN-V01.md) and [DNA design](docs/CHARACTER-LAB-V01.md). Hair and beards are automatically derived from the profile and seed; male beards become eligible at 18, and hair/beard colours use the blended heritage palette with progressive greying only after 45. The age slider starts at 6, and Character GLB export includes modules and the shared rig. See [Universal Human v0.2](docs/UNIVERSAL-HUMAN-V02.md). Optional UI verification: `node scripts/character-lab-smoke.cjs` with Playwright installed and `PROTOTYPE_URL` set to the running server origin.

## Explore

- WASD / arrow keys: pan relative to camera direction.
- Drag the canvas with a mouse button: pan. Wheel: smooth zoom.
- Q / E: rotate. Home: return to the settlement.
- ?: contextual mouse/touch help; dismiss by tapping the world or pressing Escape.
- ⋯: Character Lab, Home and Debug. Debug shows FPS, draw calls, triangles, inhabitants and camera coordinates; fog, shadows and helpers toggles.

Camera movement and zoom are bounded. The world has ten independently wandering characters generated with the Character Lab DNA pipeline. Click or tap a character to open a following profile card with name, gender, age, all five traits and the three largest heritage shares. Expand minor ancestries for the remaining shares. Close with the card button, Escape or a ground click/tap. Buildings, the hearth and well have circular navigation exclusions. There are no economy, combat or placement systems.

## Night presentation

Open ⋯ → Debug → Lighting to switch between Day and Night without reloading. Night combines cool moonlight/fog with warm flickering hearth light and emissive windows, retaining a single shadow source. Tuning values and performance notes are in [Night Mode v0.1](docs/NIGHT-MODE-V01.md).

## Main files

- `src/core/Game.ts`: startup, lighting, frame loop and diagnostics.
- `src/core/AssetManager.ts`: semantic asset registry, Draco decoding, grounded pivots and palette treatment.
- `src/world/World.ts`: deliberate settlement composition.
- `src/world/SettlementLayout.ts`: shared rotated building footprints, communal area and curved desire paths.
- `src/world/Paths.ts`: one feathered path mesh that follows the actual terrain triangles.
- `src/world/Terrain.ts`, `Environment.ts`, `Water.ts`: coast and hill height field, instanced scenery, water.
- `src/camera/RTSCameraController.ts`: smooth bounded RTS camera.
- `src/entities/Villager.ts`, `src/systems/MovementSystem.ts`: replaceable visuals and bounded steering.
- `src/config/worldConfig.ts`: seed, camera, palette, material color treatment, sunlight, ambient light, shadows, exposure, background and fog settings.
- `vite.config.ts`: original local asset serving and production copying, including local Draco decoder files.
- `docs/ASSETS.md`: complete asset inventory and license provenance.

The kit is kept in its original folder. The asset manager normalizes each model using its transformed bounding box because authored node translations center many models vertically. Clones share geometry/materials; repeated trees, rocks and ground cover use instancing. Palette changes affect only the loaded geometry in memory, never the source GLBs.

## Validation

```sh
npm test
npm run build
npm run validate:characters
```

Tests exercise deterministic randomness, coast/hill heights, shoreline continuity, level building footprints, connected paths and ten minutes of simulated movement for all ten villagers. Optional browser smoke testing requires Playwright and Chromium installed separately; run `node scripts/browser-smoke.cjs` while the dev server is running. `PLAYWRIGHT_MODULE` can point to a preinstalled Playwright package, and `PROTOTYPE_URL` can target a production preview. It checks rendering/asset loading, keyboard pan, zoom, home and debug controls, and saves `artifacts/world-prototype.png`. `node scripts/mobile-smoke.cjs` exercises native touch events in a mobile browser context, checks terrain taps, centered swipes, conventional pinch zoom and responsive controls, and saves `artifacts/mobile-lan.png`. Set `PROTOTYPE_URL` to the LAN preview address for this check.

Character Lab and World share the [Canonical Character Contract](docs/characters/character-contract.md): versioned nested CharacterDNA, Universal Human rig, #15 fit system and the [central asset registry](docs/characters/asset-registry.md). Lab JSON imports migrate legacy records to v1; exports include `schemaVersion`. Load permanent Golden Characters under Attachment & Fit debug to reproduce known morphology extremes. `npm run validate:characters` checks the registered GLBs and all Golden Characters without Blender. After publishing reviewed assets, `npm run assets:registry` regenerates measured counts, hashes and the tooling manifest. CI performs build, validation and tests; its character build works without the separately licensed scenery kit.

## Decisions and limitations

- The downloaded kit contains scenery only; villagers use the shared Universal Human rig at fixed LOD2. Character Lab additionally loads reviewed reference hair/beard modules.
- Movement uses local steering and destination retries, not pathfinding. It keeps villagers on dry ground and outside major structures; it may pause or change direction near obstacles and does not handle every small prop.
- Terrain is a deterministic faceted height field, not an infinite terrain generator. Building footprints are locally leveled and feathered into the landscape; foundations are not excavated or simulated.
- Water is a matte, gently bobbing plane with instanced subtle ripple marks, with no reflections, shoreline shader or wave simulation. Fog and hemisphere lighting provide simple atmospheric depth; no post-processing stack.
- Shadows use one directional light and a fixed 2048 map. Pixel ratio is capped at two; actual performance depends on hardware. Browser smoke performance on software rendering is not a hardware benchmark.
- The production bundle currently triggers Vite's 500 kB chunk advisory; it builds successfully. Three.js and GLTF decoding account for most of the bundle.

## Asset license

The owner confirmed the local Viking/Fjord assets were obtained from threejsassets.com under the Pack Commercial License. The published terms allow covered assets in the owner's commercial/client projects and prohibit redistribution of the asset files. See [the license](https://threejsassets.com/license#pack-commercial-license), checked September 30, 2026; the page lists version 1, July 8, 2026. The owner's purchase/account terms remain the entitlement record. This prototype assumes these 47 files are covered by that purchase.

Production builds copy the licensed kit for use by the local application. The raw kit and build outputs stay Git-ignored; collaborators must supply their own authorized copies. No public asset mirror or reusable asset bundle is created or published.

## Next steps

The scriptable Blender character optimization benchmark and /asset-lab comparison page are described in [Asset Optimization Pipeline v0.1](docs/ASSET-OPTIMIZATION-V01.md). Run npm run assets:optimize to generate three LODs and npm run assets:publish to compare them locally. Original sources, intermediate output and downloaded tools remain Git-ignored; published files in public/ are committed. npm run assets:test runs the independent Blender fixture test.

1. Build one production-direction Fjordside Viking, keeping the current placeholders for scale comparison.
2. Validate that character at close, default and overview RTS camera distances; add a simple walk cycle.
3. Tune the Character Lab distributions and occupation preferences through comparisons before expanding into VikingGenome.

## UI language

English is the default language for all user-facing UI: labels, buttons, help text, status messages and errors. Apply this rule to new features and edits across the world and all labs. Character names retain their generated cultural spelling.




### Hidden settlement site review

Environment Lab can explicitly enable **Player & hidden rival sites · v0.3e** for the Nordic Island preset. The refined fixed batch accepts seeds **42, 1983, 18, 211 and 819** (5/10). See [the placement contract](docs/SETTLEMENT-SITES-V03E.md), [current review gallery](docs/qa/settlement-sites-refinement/review.html) and [founding/expansion review](docs/SETTLEMENT-CAPACITY-REVIEW.md). This reserves CPU geography only; existing gameplay defaults and saved worlds remain unchanged. Five rejected seeds retain explicit evidence, and the feature remains opt-in under owner review. The [original 1/10 report](docs/qa/settlement-sites/report.md) is preserved as a historical measurement.

Environment Lab also offers opt-in **Environment zoning · v1 (new worlds)**. See the [versioned biome/cover contract](docs/ENVIRONMENT-ZONING-V03C.md) and [ten-seed overlay review](docs/qa/environment-zoning/review.html). Stored terrain, site reservations and old worlds are preserved. The opt-in [ground blending study](docs/PROCEDURAL-GROUND-BLENDING.md) adds native texture blending, a cool-grey rock comparison and optional climate snow; see the [matched visual review](docs/qa/ground-blending/review.html). Production defaults await owner visual approval.
