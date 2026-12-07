# Merchant knarr asset — #294

The owner supplied three Meshy exports in `Assets/Merchant`: a byrding, a knarr
and a longship. The knarr is selected for the merchant: its broad cargo hull,
visible goods, raised platform and cabin distinguish it from the player's longship.
The byrding has a more open rowboat silhouette and projecting oars. No new model
was generated and no generation service was used.

## Source and derivative

- Source: `Meshy_AI_viking_knarr_model_20261118_texture.glb`, 3,142,732 bytes,
  SHA-256 `db5926cad9989cac5777e3fff579b51b48a94d7a520e12cdd5e67801ff40b821`.
- Runtime: `public/game-assets/merchant/knarr.glb`, 691,104 bytes,
  SHA-256 `7d417dbae2a5d1e97e9ea14ff61547aa1f1bdf1d3bdeeb7ae3c1b0bfe99f7caa`.
- All 13,051 triangles, source winding, positions, normals and UVs remain exact.
  The preparation guard fingerprints actual triangle attributes across lossless
  Meshopt packing. No geometry simplification or replacement is applied.
- One base-colour texture is reduced from 2048 to 512 pixels, then encoded as
  lossless WebP. This preserves the resized image, not the original 2048px pixels.
  Encoded texture: 271,288 bytes; decoded RGBA budget: 1 MiB instead of 16 MiB.
- Original material settings remain: opaque, double-sided, roughness 1,
  metallic 0, and unchanged base-colour factor. No skin or animation is added.
- Original authoring files remain outside public output. The public manifest
  records owner-supplied provenance; no independent public-source license is claimed.

## Canonical placement

The source bow is -X, confirmed from the dragon stem and aft cabin in the
textured preview. A uniform scale of 0.5086688153556882 and +90-degree Y rotation
produce a 9.5m overall vessel, bow +Z and up +Y. The asset is already in metres;
load it at scale 1, with its root Y equal to the canonical water level.

- Full beam: 3.865878339701137m.
- Conservative footprint: half-length 4.75m, half-beam 1.9329391698505685m.
- Draft: 0.85m; waterline is local Y=0.
- Total Y bounds: -0.85m to 6.7800322303353235m, including the mast.
- This footprint includes bow/cabin/sail overhangs. It is intentionally more
  conservative than the submerged waterline contour.
- A berth needs the full footprint clear of shore, piers and the player's hull,
  plus the planner's clearance margin. The asset supplies draft, not a berth rule.
- First-version flotation is rigid and level. There are no measured support
  points or authored wave deformation; do not borrow a different hull's float rig.

## Preparation and validation

Run `node scripts/prepare-merchant-boat.mjs <owner Merchant directory>`.
This writes only the optimized GLB, its manifest and `MerchantBoatAssets.ts`.
Run `node --test tests/merchant-boat-assets.test.mjs` or call
`validateMerchantBoat()` from the normal public-asset validation gate.
The tests need only committed runtime assets; the private original is not a CI input.

Isolated Blender previews compare the canonical source and actual optimized
texture/geometry at the same waterline. The 512px map softens small painted edges
in close views. Source/cargo proportions and the waterline remain recognizable;
this is a mobile asset budget, not pixel-identical full-resolution artwork.
The renderer should also inspect the native GLTFLoader result in the actual game.
