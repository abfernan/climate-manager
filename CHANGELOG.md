# 0.2.0 — configuration reliability and modern panel

- Hybrid overview with compressor membership, floor-grouped head status, setpoint/recovery targets, inferred mode conflict, and actual sampled energy/power.
- Follow Home Assistant appearance by default; optional Light and Dark appearances.
- Fixed stale draft replacement from background refresh; guard delayed responses and prevent edits during save. Persist one complete config transaction and report saved revision, membership count and elapsed server time.
- Searchable entity pickers, lazy sections, capped search results, room-scoped presence/cover/opening choices, and explicit Add/remove lists for environmental and ERV telemetry.
- Bulk and individual head assignment; automatic floor discovery and built-in outdoor temperature fallback with provenance and freshness.
- Categorized searchable controller settings, clearer import with Merge/Replace preview, retained configuration schema 1 and database paths.
- Regression checks for equipment, telemetry, stale asynchronous refresh and assignment persistence. Browser and live HA acceptance testing still pending.
- No automatic compressor mode changes, compressor frequency dependency, native dashboard cards or predictive control added.

# 0.1.0 — commissioning pilot

- Initial local policy engine, equipment/profile configuration, Monitor Only/Paused/Managed operating states.
- Editable schedules, special schedules, occupancy approval, manual overrides and gradual recovery.
- Sidebar UI, policy simulator, configuration history, backup and restore.
- Heat pump conflict observation, telemetry, data exports and automation actions.
- Managed setpoint writes are experimental and opt-in. No automatic mode changes, power changes, compressor changeover or advanced predictive optimization.
- Standalone policy/storage tests pass; live HA and HACS verification pending.
