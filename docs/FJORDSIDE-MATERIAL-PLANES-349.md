# FjordSide material planes review

[Owner review on PR #349](https://github.com/sidesliders1983/Pillagers/pull/349#pullrequestreview-6294228925) asked to compare the existing lighting study with a distinct material treatment. [The first atmosphere evidence](FJORDSIDE-ATMOSPHERE-STUDY-348.md) remains available.

After the owner approved the material treatment, `/fjord-play` uses it together with the atmosphere layers. The sun follows the existing calendar and the late-day treatment blends in with solar elevation. Add `?atmosphereMaterials=off` to compare with the new lighting alone or `?atmosphereStudy=off` to return to the original presentation. The fixed comparison links below keep their original meaning.

## Compare in game

Open `/fjord-play` with `atmosphereStudy=day`, `golden` or `blue`. Load the [same seed-17 save](qa/fjord-atmosphere-348/seed-17.json) through **Load game → Import campaign → Continue campaign**. The looks have three matched variants.

| Variant | Additional URL options |
| --- | --- |
| Current game treatment at the chosen solar sample | `atmosphereLayers=none` |
| Existing PR lighting, palette, fog, dressing and water choices | Omit both additional options |
| Existing PR treatment and material planes | `atmosphereMaterials=planes` |

`day` uses the ordinary northern daylight at 45° with the game's own exposure, sun and fog. Palette and dressing still respond to their respective switches. The two evening samples and settings come from the first study. Outside the comparison, the material switch can also follow the normal calendar. `atmosphereMaterials=terrain`, `canopy`, `stone` and `timber` enable one family. `atmosphereMaterials=native` uses terrain vertex colours as the native comparison. All options are scoped to the page URL.

## Surface treatment

- **Terrain.** The current game already uses approved ground maps and zoned blend masks. The native trial adds colour to that same vertex buffer using a broad spatial field, elevation and slope. The alternative remaps a small portion of source albedo value inside the current standard material, then blends cooler shaded greens into warmer olive and ochre. It shares the existing blend masks, material atlas and seasonal snow coverage.
- **Canopy.** The existing tree leaves use three softly blended broad value bands from world-oriented normals. Upturned planes carry more warmth, and side planes keep cooler shadow hues. The current per-instance colour variation, textures and wind shader still run.
- **Stone.** Exposed terrain rock and authored rock/boulder batches use the same fixed orientation bands, with cool blue-grey lower faces and lighter upper faces. Rock batches share one copy per source material and restore the original bindings when replaced.
- **Timber.** The homestead, farmhouse and longhouse use the existing seasonal instance-owned material. A gentle lift in darker albedo values gives roofs and walls more definition under blue fill while preserving the original emissive apertures. Resident materials and the HUD use their regular rendering paths. Grain, normal and roughness maps keep their ordinary response.
- **Water.** The first study already supplies an optional deep and shallow grade. The current transmission term is driven by viewing angle, so a change to that curve would affect the whole fjord at different camera pitches. The material variant keeps that curve and the water grade shared with the lighting-only variant. Water motion and shared sun direction stay with the approved adapter.

The extra colour calculation executes before existing seasonal masking and native shading. It preserves geometry, instance counts, normal and roughness maps, emissive lighting, fog-of-war, tone mapping and the shadow source. The program cache keys identify each treatment. They carry no per-person or per-plant data. Original FjordSide assets supply all the images.

At neutral RTS zoom, the native terrain comparison keeps the existing texture contrast and adds a light colour shift to wider zones. The terrain shader makes that separation more evident with the same maps and camera. The roof and yard edges show the clearest local change. The nearby conifers stay dark with more subtle changes on the lit needle cards. Rock shifts are localized to the exposed terrain and shoreline rocks. The shoreline grade in the lighting study already separates it from those rocks, so this pass uses that grade unchanged.

## Images

Each sheet shows the current style, the initial lighting study, and the same lighting with material planes. The upper row shows the normal gameplay camera and the lower row shows the close settlement camera.

| Solar sample | Desktop Standard | Mobile Low |
| --- | --- | --- |
| Neutral daylight | [Desktop](qa/fjord-material-planes-349/desktop-day.webp) | [Mobile](qa/fjord-material-planes-349/mobile-day.webp) |
| Golden hour | [Desktop](qa/fjord-material-planes-349/desktop-golden.webp) | [Mobile](qa/fjord-material-planes-349/mobile-golden.webp) |
| Blue hour | [Desktop](qa/fjord-material-planes-349/desktop-blue.webp) | [Mobile](qa/fjord-material-planes-349/mobile-blue.webp) |

[Matched crops for the native approach and each shader family](qa/fjord-material-planes-349/families-day.webp)

In the Low blue-hour RTS capture the material pass lifts the home fronts and roof edges modestly. The residents still read as small figures at that distance. The stronger gain in resident contrast comes from the earlier evening fill adjustment. Blue-hour mobile readability remains an owner review point.

## Reproduce

Start the current review server with `QA_GOLDEN=1 QA_PORT=5195 node scripts/qa/fjord-runtime-server.mjs`. Point `PLAYWRIGHT_MODULE` at Playwright and `QA_CHROMIUM` at Chromium. Run:

```sh
QA_ORIGIN=http://127.0.0.1:5195 \
QA_SAVE=docs/qa/fjord-atmosphere-348/seed-17.json \
QA_LOOKS=day,golden,blue QA_MATERIALS=off,planes QA_FRAMES=6 \
node scripts/qa/capture-fjord-atmosphere.mjs
```

For neutral isolation, use `QA_LAYERS=all QA_LOOKS=day QA_MATERIALS=native,terrain,canopy,stone,timber QA_FRAMES=0`. The capture harness checks the same saved Core, world blueprint, actors and camera matrices, then replays seven ticks in each case.


## Checks and measurements

All 23 captures used the checked-in seed-17 save at Summer 800, tick 500. The harness verified identical camera and actor poses within each tier, the same world blueprint and Core save, and the same Core result after seven additional ticks. The captures use the runtime and harness changes in `8dea6582`. The audit began before that commit was written, so its raw source fields record the base SHA and the tracked runtime diff separately.

Chromium used SwiftShader at 1280 × 800 Standard and 430 × 840 emulated Low. Draw counts include the shadow pass. Frame CPU and shadow CPU columns report medians across the short RTS sample. The GPU column lists available query samples from the software renderer. Shared-host contention dominates these short timings. A physical phone and a hardware GPU were unavailable.

| Quality | Solar sample | Variant | Draw calls | Materials | Programs | Textures | Frame CPU ms | Shadow CPU ms | GPU ms (samples) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standard | Neutral | Current | 303 | 110 | 83 | 102 | 22.1 | 2.4 | 1841.8 (1) |
| Standard | Neutral | Light and palette | 303 | 110 | 83 | 102 | 23.3 | 2.1 | 2549.1 (1) |
| Standard | Neutral | With planes | 303 | 110 | 85 | 102 | 18.1 | 3.3 | 1455.8 (1) |
| Standard | Golden | Current | 306 | 110 | 84 | 102 | 17.9 | 2.7 | 1895.8 (1) |
| Standard | Golden | Light and palette | 304 | 110 | 84 | 102 | 27.8 | 2.9 | 1227.1 (1) |
| Standard | Golden | With planes | 304 | 110 | 86 | 102 | 21.4 | 1.8 | 1281.9 (1) |
| Standard | Blue | Current | 306 | 110 | 84 | 102 | 16.3 | 2.4 | 795.2 (1) |
| Standard | Blue | Light and palette | 306 | 110 | 84 | 102 | 15.7 | 1.8 | 808.5 (1) |
| Standard | Blue | With planes | 306 | 110 | 86 | 102 | 14.8 | 2.1 | 828.1 (1) |
| Low | Neutral | Current | 235 | 110 | 79 | 102 | 21.2 | 3.2 | 1784.6 (1) |
| Low | Neutral | Light and palette | 235 | 110 | 79 | 102 | 16.2 | 2.4 | 1243.2 (1) |
| Low | Neutral | With planes | 235 | 110 | 81 | 102 | 30.0 | 2.3 | 1109.9 (1) |
| Low | Golden | Current | 238 | 110 | 80 | 102 | 26.7 | 2.3 | 1323.7 (1) |
| Low | Golden | Light and palette | 244 | 110 | 80 | 102 | 19.7 | 3.4 | 1694.5 (1) |
| Low | Golden | With planes | 244 | 110 | 82 | 102 | 17.5 | 3.0 | 873.3 (1) |
| Low | Blue | Current | 238 | 110 | 80 | 102 | 14.1 | 1.6 | 949.1 (1) |
| Low | Blue | Light and palette | 238 | 110 | 80 | 102 | 27.4 | 1.6 | 1394.5 (1) |
| Low | Blue | With planes | 238 | 110 | 82 | 102 | 12.3 | 1.8 | 621.9 (1) |

The material pass added two cached programs in every pair. Draw calls, material counts and texture counts matched the lighting-and-palette variant. All five isolated day cases recorded 303 draw calls at Standard. The production build and 59 focused tests passed, including seasonal snow, fog, home lighting and instance material restoration. [Raw render and capture data](qa/fjord-material-planes-349/measurements.json)

## Owner decision

Compare the terrain and timber in neutral daylight first, then the houses and residents in the blue-hour RTS images. Choose whether to keep the lighting study, take the material treatment forward, or revise an individual family before approving a global FjordSide look.
