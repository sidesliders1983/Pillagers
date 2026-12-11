# FjordSide material planes review

[Owner review on PR #349](https://github.com/sidesliders1983/Pillagers/pull/349#pullrequestreview-6294228925) asked to compare the existing lighting study with a distinct material treatment. [The first atmosphere evidence](FJORDSIDE-ATMOSPHERE-STUDY-348.md) remains available.

## Compare in game

Use the draft branch and open `/fjord-play` with `atmosphereStudy=day`, `golden` or `blue`. Load the [same seed-17 save](qa/fjord-atmosphere-348/seed-17.json) through **Load game → Import campaign → Continue campaign**. The looks have three matched variants.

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

## Reproduce

Start the current review server with `QA_GOLDEN=1 QA_PORT=5195 node scripts/qa/fjord-runtime-server.mjs`. Point `PLAYWRIGHT_MODULE` at Playwright and `QA_CHROMIUM` at Chromium. Run:

```sh
QA_ORIGIN=http://127.0.0.1:5195 \
QA_SAVE=docs/qa/fjord-atmosphere-348/seed-17.json \
QA_LOOKS=day,golden,blue QA_MATERIALS=off,planes QA_FRAMES=6 \
node scripts/qa/capture-fjord-atmosphere.mjs
```

For neutral isolation, use `QA_LAYERS=all QA_LOOKS=day QA_MATERIALS=native,terrain,canopy,stone,timber QA_FRAMES=0`. The capture harness checks the same saved Core, world blueprint, actors and camera matrices, then replays seven ticks in each case.
