# FjordSide atmosphere study

[#348](https://github.com/sidesliders1983/Pillagers/issues/348) compares two lighting treatments in one playable settlement. The reference direction is simplified Nordic landscape composition, warm planes against cooler shade, and depth from broad values and haze. The study uses FjordSide's own world geometry and assets.

## Current main

The source baseline is `299351f6`. The current WorldLighting samples the approved northern annual curve in `NorthernSeasonalLight.ts` at 135° bearing from +Z towards +X. It interpolates confirmed calendar/weather values, runs one directional shadow map and one hemisphere, and uses ACESFilmic. The campfire and the assigned home light masks supply local warmth. The low and standard profiles cap shadow maps at 1024 and 2048 pixels respectively. The historical [#59 lighting report](qa/northstar-lighting/report.md) explored low sun and larger shadow changes. [#236](NORTHERN-SEASONAL-LIGHT-236.md) and [#237](UNIFIED-SUNLIGHT-237.md) describe the owners subsequently adopted.

The Iceland ground materials and seasonal tints already layer authored albedo, terrain masks, wear, rock and snow. The approved instanced nature, parcel clearance and [#203 dressing](SETTLEMENT-DRESSING-203.md) supply existing cover groups, yards and props. The current water adapter takes the same world-space sun as the landmark and terrain shaders. Discovery and the separate distance fog both remain active. The original [#180 audit](FJORDSIDE-VISUAL-QUALITY-AUDIT-180.md) predates these owners. The current fixture shows a strong shoreline and readable yard grouping, with relatively dark ground and canopies once the sun is low. The test focuses on the separation of timber, grass, cool distance and localized fire.

The actual Golden Bodyfit resident models from main keep their mesh, fitting, materials and animation. The separate Sites character study does not supply game assets to this comparison.

## Controls

On this review branch, pass `?atmosphereStudy=auto` to `/fjord-play` to follow the current calendar with the study layers. `golden` and `blue` hold the display sun at two existing solar samples. They leave the saved season, Core clock, weather and all gameplay commands under their original owners. The comparison's baseline uses the same fixed visual sample with `atmosphereLayers=none`.

The five independent URL layers are `light`, `palette`, `fog`, `dressing` and `water`. Separate enabled layer names with commas. Omitting `atmosphereLayers` while a valid look is active enables all layers. With no study look, the normal presentation runs.

## Candidate parameters

| Family | Palette token | Application |
| --- | --- | --- |
| Grass | `#E9EDCC` | Olive multiplier over existing grass albedo and zone variation |
| Canopy | `#D7E3BB` | Muted moss multiplier over season-owned foliage copies |
| Soil, paths and shore sand | `#F2D5A9` | Ochre multiplier over existing material masks |
| Stone | `#E1EAF2` | Cool rock multiplier. Existing slope-dependent snow and summit cap stay active |
| Timber and roofs | `#F4DDC4` and `#ECCBBB` | Atlas-preserving tint on instance-owned home materials. Named roof/shingle and stone materials use family-specific tokens |
| Seasonal snow | `#E1EDF3` | Subtle cool tone with the original season amount and mask |
| Yard cover | `#B9C395` | Quieter value on the existing grass and shrub groups beside households |

| Setting | Golden hour | Blue hour |
| --- | --- | --- |
| Sun elevation and bearing | +10°, 38° across the open-water side. Baseline bearing 135° | −3°, 135° |
| Direct tint and intensity multiplier | `#FFB76F`, ×1.52 | `#B2C9F0`, ×0.87 of the solar sample below the horizon |
| Hemisphere sky and ground target | `#AFC8E5` and `#A39A85` | `#ADC9EF` and `#7D8EAA` |
| Fill and exposure multipliers | ×1.34 and ×1.18 | ×1.49 and ×1.19 |
| Haze tint and near/far multipliers | `#B4B8B2`, ×0.53 and ×0.83 | `#637C92`, ×0.43 and ×0.72 |
| Deep and shallow water target | `#153D51` and `#407D76` | `#142D45` and `#2D687E` |

The tokens tint rendering inputs and are not pixel colors. Normal and roughness maps, water geometry and detail, trees, ground heights, prop footprints and shadow settings stay with their existing owners. No shaders, textures, materials, lights or passes are created by the look switches. The short lens and the pan/orbit review use the existing RTSCameraController; prop silhouettes and texture contrast do the composition work at the same camera pose in each pair.

## Reproduce the comparison

Run `QA_GOLDEN=1 QA_PORT=5191 node scripts/qa/fjord-runtime-server.mjs`, then run `node scripts/qa/capture-fjord-atmosphere.mjs` with `PLAYWRIGHT_MODULE` pointing at the installed Playwright module. Set `QA_CHROMIUM` to a system Chromium for the software-rendered run. `QA_OUTPUT` selects the output folder. `QA_LAYERS='none;light;palette;fog;dressing;water;all'` produces isolated cases. The script prepares a reproducible seed-17 summer save with three occupied homes, real farm/wood/fish professions, ten residents and a lit campfire via public Core commands. It checks matching Core, blueprint, calendars, actor poses and matrices before writing each visual pair.

**Owner decision** — adopt the candidate, revise a specific layer, or keep the current treatment. Judge the golden warmth and the blue-hour figure and roof contrast at RTS zoom first.
