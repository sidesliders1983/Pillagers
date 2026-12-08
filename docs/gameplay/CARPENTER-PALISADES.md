# Carpenter and palisades

## Building in Fjord Play

Open a home from **Settlement → Homes**, or select the Community Hearth. Open **Fortifications**, choose a resident, then choose **Appoint Carpenter** if the resident needs that occupation. Select a wall line and use **Find clear ground** or **Choose on map**. The map places the first post. **Rotate 45°** changes the direction. Endpoints within 1.25 m snap to an existing connector. The preview shows the entire line, its cost and any placement conflict. Closing the preview spends nothing.

**Confirm construction** reserves the quoted Materials. Start the simulation and the named Carpenter walks to the worksite. Short construction stakes mark the reservation. Select the stakes or reopen the project from the panel to see progress, assign another Carpenter or cancel. The finished gate opens inward. Select the gate or its project to close or reopen it. The doorway and its swing must be clear when the gate changes state. The project list also provides touch controls for small or distant sections.

## Try the saved settlement

On the `/fjord-play` start screen, choose **Load game → Import campaign**, select `docs/qa/311-palisades/saves/fjordside-palisade.json` from your checkout, then choose **Continue campaign**. [Save file](../qa/311-palisades/saves/fjordside-palisade.json)

In this seed-42 settlement, Daugirdas has finished two half walls and a closed gate. Open **Settlement → Homes**, select the first household, then choose **Fortifications → founding-clan/palisade-1 → Open gate**.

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

## Verification

The source revision for the Chromium desktop and emulated touch runs and the package measurements was `b8bdc4a3`. Chromium opened a new seed-42 campaign from the normal menu. Daugirdas took the Carpenter occupation, reserved all five founding Materials and completed the two half walls and gate. After closing the gate and reloading the campaign, the same project still showed its closed gate and its receipt for five Materials used. The clock advanced with the door closed before and after reload. Opening it restored the passage. Physical-device testing remains open.

Run `node --test tests/palisades.test.mjs` for the deterministic movement, accounting and save fixtures. With a locally served game package, run `node scripts/qa/check-palisade-play.mjs URL OUTPUT_DIR desktop` or use `touch` as the last argument. The browser check uses the same optional `PILLAGERS_PLAYWRIGHT_MODULE` and `PILLAGERS_CHROMIUM` settings as the other browser measurements.

| Package measured with `pnpm run package:game` | Main `bfac5c9d` | First milestone `b8bdc4a3` | Change |
| --- | ---: | ---: | ---: |
| Published files | 501 | 503 | +2 |
| Expanded bytes | 117,012,376 | 117,193,390 | +181,014 |
| ZIP bytes | 103,413,014 | 103,479,318 | +66,304 |

The runtime GLB and manifest together add 149,720 bytes. Both packages passed the existing publication limits.

The desktop captures show the closed gate and the same project after continuing the campaign. [Closed gate](../qa/311-palisades/desktop-closed.webp) · [Restored open gate](../qa/311-palisades/desktop-restored.webp)

The touch captures show the compact placement review and the restored gate on a 393 × 852 viewport. [Placement review](../qa/311-palisades/touch-preview.webp) · [Restored open gate](../qa/311-palisades/touch-restored.webp)

## Rival settlement

The physical island rival can commission one paid wall, half wall or gate at a time. Its Carpenter walks to the site and works there under the same rules as yours. Occupied homes, existing work routes and the last usable exit stay accessible. The rival can add a secondary gate after two completed flanks. A wall must lengthen a known land approach by at least two navigation grid spacings to qualify. The planner ranks the benefit per Material and gives the last known hostile approach triple weight.

| Rival's current assessment | Desired maximum sections | Gross Materials per 1,000 ticks |
| --- | ---: | ---: |
| Calm | 4 | 3 |
| Watchful | 8 | 5 |
| Alarm | 16 | 7 |

A fresh local sighting puts the clan on watch. An Alerted sighting remains relevant for 250 ticks. A Hostile sighting or locally witnessed hostile encounter raises alarm for 500 ticks and keeps the clan watchful through tick 2,000. The rival stores up to 16 distinct incidents. A gate can close when a hostile visitor is actually seen approaching it. After 100 ticks without such a sighting it can reopen. An occupied door, the last exit and a resident's necessary return route take priority. Actual wall height, posts, gate leaves, terrain and the open aperture affect both clans' sightlines.

The rival reviews construction every 25 ticks. It keeps an occupied-building upkeep reserve, the cost of one urgently needed home and two operating Materials. It can spend at most half the remaining surplus and must keep Food at or above 125% of its current seasonal requirement before starting construction. An occupied building with maintenance debt pauses new projects. The spending window counts every paid deposit, including a project that is later cancelled.

An available Carpenter has first choice. The rival may temporarily assign another eligible resident while preserving its last productive food and Materials workers. Before borrowing a productive worker it checks its own Food, upkeep and work progress across the next 1,000 ticks, including Winter debits and the occupation switch penalty. A paid job can wait for a replacement. After 1,000 ticks without labour it can be cancelled under the normal refund rule.

In Fjord Play, a rival section appears when its footprint is in current view and your settlement or scouts have a clear sightline to the timber. Seeing the ground behind a wall does not reveal a gate there. A scout who walks around the wall or sees both gate leaves through an opening can inspect the gate's current pose. Closing the opening hides the rear gate and its selection immediately. Select visible sections to inspect a wall, construction stakes or a gate. Your own palisades keep their ordinary project controls.

### Try the rival wall

Import the seed-42 campaign from **Load game → Import campaign**, then choose **Continue campaign**. Two founding-clan scouts have reached the rival settlement. The saved camera faces the rival's completed four-metre wall. Select **Palisade visit** to fold away the expedition controls, then select one of the timbers. The test clan started with extra Food and Materials and an appointed Carpenter, then chose and paid for this site through normal simulation. [Importable campaign](../qa/343-rival-defence/saves/observed-rival.json)

The verification report includes matched encounters, seasonal captures, performance measurements and package sizes. [Verification report](../qa/343-rival-defence/README.md)
