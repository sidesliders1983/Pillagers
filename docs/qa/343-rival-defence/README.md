# Rival palisades on the physical island

## Play the saved encounter

In Fjord Play choose **Load game → Import campaign**, choose the JSON, then **Continue campaign**. Select **Palisade visit** to collapse the expedition controls and click a timber in the middle of the wall. The camera and the expedition survive import. [Seed-42 campaign](saves/observed-rival.json)

This campaign began with the seed-42 island from the player palisade test. For a reproducible funded case, the rival received 1,000 Food, 30 Materials and one eligible Carpenter. The planner decided where to build. Its four-metre wall consumed two Materials and 80,000 work units from one named worker. Two player scouts subsequently followed accessible land routes from home until their real observation covered the whole section. Neither the wall nor the player visibility mask was inserted into this save.

## Simulation checks

| Scenario | Observed result |
| --- | --- |
| Funded narrow approach between ridges | A named Carpenter travelled to the paid site, supplied the recorded work and finished one legal module. A poor clan on the same terrain deferred. The open plain supplied insufficient marginal benefit. |
| Food, housing, upkeep and other workers | Food below the actual threshold, maintenance debt, an unhoused living household or inadequate surplus stopped new deposits. The last productive food and Materials workers stayed in their occupations. A productive loan that failed the imminent Winter debit was declined. |
| Failed final admission | A protected route introduced between scoring and final validation rejected the scratch appointment and commission together. The occupation history, stock and receipt ledger stayed consistent. A housed farmer whose reassignment also changed farmyard function retained the exact occupation receipt through save and load. |
| Paid work and intervention | Ordinary custom Carpenter income was credited on the commission tick. The worker supplied construction labour subsequently. A replacement resumed a partial job for its original deposit. A later manual role and lock survived cancellation. A stalled job produced one proportional refund. |
| Calendar, caches and replay | A first project appeared inside a batch that crossed Winter. Continuous ticks, partitions, a restored active worker and cold versus warm terrain data produced the same state and ledger. A one-expansion limit deferred the paid completion, then a later sufficient proof completed it once. |
| Threat and gate | An actual expedition produced Suspicious, Alerted and Hostile observations. It closed an outward gate, which reopened 100 ticks after the last relevant confirmation while the clan was still alarmed. The incident and the ensuing encounter occupied one memory entry. The old alarm decayed to watchful and then calm. |
| Matched site visit | The same group and orders met a bare approach at relative tick 59. With four paid wall sections, the group diverted from the z=120 corridor through z=136 and the engagement began at tick 64. Both groups returned. Their recorded exchanges respected the physical blockers. |
| Observation, picking and assets | Mapped ground and a partly observed gate sweep exposed no current section. Fully visible stakes and walls exposed a read-only description. A delayed kit decode, equal epochs for different owners, a divergent terrain object and a subsequent hide produced only the current owner's instances and picks. |
| Repetition | Ten ordinary construction/cancellation, gate change and save/load cycles retained the exact stock balance, one gate identity and one receipt per command. Multiple Winters of rival planning created no offensive dispatches. |

The focused fixtures use genuine game commands for construction, exploration, encounters and withdrawal. The gate and matched four-part comparison line were deliberately commissioned for those fixtures. The earlier player tests also cover connector fitting, swing clearance, protection of occupied footprints and blocked access to goods. A separate traffic fixture left one resident a single usable return crossing. Its live route reopened a recently closed gate before the 100-tick timeout, and the resident walked through at the normal movement rate. [Rival tests](../../../tests/rival-defence.test.mjs) · [Gate and encounter tests](../../../tests/rival-defence-encounters.test.mjs) · [Shared kit tests](../../../tests/palisades.test.mjs)

## Headless simulation

Timing uses Node 24.22.3 on the shared Linux Cloud host with a monotonic timer outside Core. Each sample advances one authoritative tick. The planner interval includes its observation and gate policy. The complete command also includes cloning, validation, economy, ordinary physical simulation and completion checks. Expansion counters include the rival's construction and gate checks before speculative planning. The figures describe this run. The deterministic limits apply independently of wall-clock speed.

| Fixture | Ticks | Planner p50 / p95 / max (ms) | Max command (ms) | Max candidates / attempts / forecasts | Max A* expansions |
| --- | ---: | ---: | ---: | ---: | ---: |
| affordable cliff | 1100 | 0.005 / 0.059 / 33.365 | 40.283 | 10 / 2 / 3 | 2,396 |
| open plain | 1100 | 0.005 / 0.065 / 20.221 | 53.359 | 2 / 2 / 3 | 262 |
| poor cliff | 1100 | 0.005 / 0.036 / 1.214 | 183.162 | 0 / 0 / 0 | 0 |
| 0 built walls / 0 gates | 250 | 0.003 / 0.010 / 3.283 | 28.463 | 2 / 2 / 3 | 221 |
| 0 built walls / 2 gates | 250 | 0.002 / 0.296 / 18.039 | 123.709 | 2 / 2 / 3 | 221 |
| 32 built walls / 2 gates | 250 | 0.002 / 0.014 / 5.493 | 131.986 | 2 / 2 / 3 | 221 |
| 128 built walls / 2 gates | 250 | 0.002 / 0.076 / 23.120 | 119.514 | 2 / 2 / 3 | 360 |

The large layouts were paid for and completed using regular player commissions. Their snapshots were advanced to the same calendar tick before measuring the rival. The autonomous extent cap remains 4, 8 or 16. The deliberately exhausted proof has its own regression with a one-expansion allowance.

## Normal-game captures

The four captures use campaign 42, the same observed module, the saved camera and a 960 × 640 Chromium viewport. The expedition continued to observe the wall as the ordinary calendar advanced into Winter and Summer. Low and Standard both use the existing seasonal kit. [Summer Low](summer-low.webp) · [Summer Standard](summer-standard.webp) · [Winter Low](winter-low.webp) · [Winter Standard](winter-standard.webp)

## Renderer and retained resources

The isolated renderer used the seed-42 terrain, the saved camera, 640 × 400 pixels and Chromium SwiftShader. Each row has 30 timed full draws after four warm-ups. A one-pixel WebGL readback waits for the draw to complete. Counts include the shadow and colour passes at the Low 1,024 or Standard 2,048 shadow-map size. The same two gates remain at fixed positions at every wall count. The Standard baseline follows the Low series with templates already loaded.

| Quality | Walls + gates | Draw p50 / p95 (ms) | All-pass calls | All-pass triangles | Retained geometries / active kit materials / renderer textures |
| --- | ---: | ---: | ---: | ---: | ---: |
| Low | 0 + 0 | 0.5 / 2.3 | 0 | 0 | 0 / 0 / 2 |
| Low | 0 + 2 | 12.5 / 53.1 | 8 | 1,968 | 4 / 1 / 4 |
| Low | 32 + 2 | 76.9 / 149.5 | 10 | 31,152 | 5 / 1 / 4 |
| Low | 128 + 2 | 179.6 / 429.3 | 10 | 118,704 | 5 / 1 / 4 |
| Standard | 0 + 0 | 0.6 / 1.2 | 0 | 0 | 5 / 0 / 4 |
| Standard | 0 + 2 | 28.2 / 72.9 | 8 | 1,968 | 5 / 1 / 4 |
| Standard | 32 + 2 | 88.1 / 191.0 | 10 | 31,152 | 5 / 1 / 4 |
| Standard | 128 + 2 | 284.2 / 438.9 | 10 | 118,704 | 5 / 1 / 4 |

Ten cycles of unfinished/complete sections, gate poses, JSON round-trips, hiding, revealing and alternating shadow quality all ended with five retained geometries, four renderer textures and five instanced batches. The kit was fetched once. Every visible scale used one kit material and one atlas. Unchanged input retained its mesh identities. The separate full-scene runner uses the same campaign camera and a 600 × 400 viewport. Each layout records 20 frame intervals at each quality. Browser request events count actual kit transfers throughout that scene lifecycle. [Raw measurements](measurements.json) · [Full-scene results on PR #344](https://github.com/sidesliders1983/Pillagers/pull/344)

A second Chromium session loaded the production package through **Load game → Import campaign → Continue campaign** and selected a timber. The read-only notice said “Observed rival palisade.” There were zero open project dialogs, zero browser errors and no QA bridge in that build.

## Published package

| Game-only package | Main e4f94deb | Rival construction eb75e954 | Difference |
| --- | ---: | ---: | ---: |
| Files | 503 | 503 | 0 |
| Expanded bytes | 117,193,407 | 117,220,908 | +27,501 |
| ZIP bytes | 103,479,337 | 103,489,999 | +10,662 |

Both builds passed publication validation using the same packaging toolchain. The existing kit has one atlas and one material. All 14 island recipes were regenerated on the same host at both revisions and produced identical bytes between revisions. The existing published island transports and canonical hashes were retained.

## Reproduce

Run `node --test tests/rival-defence*.test.mjs tests/palisades.test.mjs` and `node scripts/qa/measure-rival-defence.mjs` for the simulations. Start the optional renderer audit with `QA_GOLDEN=1 QA_PORT=5196 node scripts/qa/fjord-runtime-server.mjs`, then run `node scripts/qa/measure-rival-palisades.mjs http://127.0.0.1:5196/fjord-play /tmp/rival-measurements`. Run `node scripts/qa/profile-palisade-kit.mjs http://127.0.0.1:5196 /tmp/kit.json` for the isolated draw and lifecycle series. Pass `frames` or `captures` after the output directory to run one part of the full-scene audit. Use the usual `PILLAGERS_PLAYWRIGHT_MODULE` and `PILLAGERS_CHROMIUM` variables if Chromium and Playwright are installed outside the project. Build the distributable with `pnpm run package:game`.

Physical-device performance has not been tested.
