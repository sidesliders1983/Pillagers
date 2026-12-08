# Carpenter and palisades

## Building in Fjord Play

Open a home from **Settlement → Homes**, or select the Community Hearth. Open **Fortifications**, choose a resident, then choose **Appoint Carpenter** if the resident needs that occupation. Select a wall line and use **Find clear ground** or **Choose on map**. The map places the first post. **Rotate 45°** changes the direction. Endpoints within 1.25 m snap to an existing connector. The preview shows the entire line, its cost and any placement conflict. Closing the preview spends nothing.

**Confirm construction** reserves the quoted Materials. Start the simulation and the named Carpenter walks to the worksite. Short construction stakes mark the reservation. Select the stakes or reopen the project from the panel to see progress, assign another Carpenter or cancel. The finished gate opens inward. Select the gate or its project to close or reopen it. The doorway and its swing must be clear when the gate changes state. The project list also provides touch controls for small or distant sections.

## Economy and saves

| Module | Span | Materials | Work at 100% productivity |
| --- | ---: | ---: | ---: |
| Full wall | 4 m | 2 | 8 ticks |
| Half wall | 2 m | 1 | 4 ticks |
| Gate | 4 m | 3 | 12 ticks |

The starter line of two half walls and a gate costs 5 Materials and takes 20 full-productivity ticks after arrival. A full-size version costs 7 Materials and takes 28. These are prototype rates chosen to make the starter layout affordable with the founding stock. The first commission records the rates in the save. Actual progress per tick uses the Carpenter’s occupation aptitude, age, apprenticeship bonus, home specialization and recent occupation changes.

One Carpenter can work one project at a time. Travel, care, territorial duty, absence and death supply no construction labour. Changing occupation pauses the job. A replacement Carpenter can resume it. Each terminal receipt accounts for all reserved Materials. Completion consumes the full reservation. Cancellation consumes the cost multiplied by the completed work fraction, rounded up to whole Materials, and refunds the remainder once. An occupied footprint at completion keeps the project waiting. Jobs, owner and segment identities, gate position and receipts survive save and load.

Carpenter retains the existing occupation ID `boatbuilder`. Saved occupations, history and skills use that ID. Boatbuilding remains the maritime context of the role. Fortifications use the existing general Materials stock supplied by Woodworkers. Salvage, the longship transport system and Smith recipes retain their own commands.

## Footprint and art source

Connector A to B runs along local +X, +Y is up and +Z faces outside. Posts are 0.4 m wide, the wall stands 2.4 m high, and a single section accepts a maximum terrain rise of 0.30 m with 0.18 m of ground embed. The gate has a 3.6 m clear opening between its posts, with each leaf hinged 1.8 m from the center. The simulation tests individual oriented bodies with 0.4 m route clearance. Residents use their existing 0.48 m body radius, including the occupancy check before closing a gate. Building reserves the footprint and swing. Movement and contact consult the completed bodies. Paid jobs, placement and gate changes run in Core.

The first playable kit uses the outer upright and cap from the existing repository model `public/terrain/palisade-wall.glb`. Its source SHA-256, measured part bounds, local connectors, pivots, UV atlas and output hash are recorded in `public/game-assets/fortifications/manifest.json`. To reproduce the kit, run `node scripts/prepare-palisade-kit.mjs`. Build and package validation decode the delivered GLB and check the recorded geometry and texture.

| Runtime measurement | First playable kit |
| --- | ---: |
| Full wall with two end posts | 456 triangles |
| Half wall with two end posts | 240 triangles |
| Gate frame, two leaves and two posts | 492 triangles |
| Shared materials / atlases | 1 / 1 |
| 512 × 512 atlas PNG | 28,223 bytes |
| Decoded RGBA8 / with full mip chain | 1,048,576 / 1,398,100 bytes |
| Runtime GLB | 145,604 bytes |

The separately commissioned Meshy upright has task ID `01a254e3-a8b4-7734-8fa9-19746a1e3489`. Its low-poly preview used 5 credits with a target of 120 triangles. The Cloud network policy blocked the source download, so its topology and appearance still await inspection. The published prototype measurements above come from the repository-derived kit.

## Issue 311 follow-up

The first milestone covers the player settlement. Rival construction decisions and discovery-dependent presentation, matched encounter comparisons, seasonal and quality captures, and the 0/32/128-section performance series remain open.
