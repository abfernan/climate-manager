# 0.3.2 — Numeric ESPHome delivery

- Opt-in verified numeric temperature and humidity actions, periodic or on report.
- Configurable 75-minute delivery cap; stale/unverified reports suspend pushes.
- Independent per-head configuration and master enable; Paused stops delivery.
- Delivery diagnostics and ESPHome migration guide. No existing alias changes.

# 0.3.1 — Sensors tab

- Show all discovered monitor channels and mapped HA-only sources, with device metadata and actual payload status.
- Passive session report interval statistics, overdue counts, and sampled freshness coverage; no radio probes.
- Enforce the tighter monitor/Climate Manager cutoff without waiting for the monitor's next refresh.
- Sensors tab search and attention filter, automatic local refresh.

# 0.3.0 — report-aware sensor mappings

- Resolve physical sensor mappings to actual Zigbee report entities; preserve existing selections.
- Independent temperature, humidity and device activity ages and diagnostics.
- Actual report payload transport per configured head, opt-in on ESPHome; no existing alias replacement.
- Record measurement diagnostics and exclude stale humidity from analytics.
- Additive config migration for humidity and device activity thresholds.
- Separate configurable 61-minute report-gap warning (diagnostic only).

# 0.2.2 — measured energy activity diagnostics

- Overview compares measured energy by reported head activity across heat pumps. Today, Yesterday and Last 7 calendar days.
- Separate active, all-idle, all-off, idle + off, other, changed and unknown intervals; show idle energy share, mean idle/off watts, observed idle time and interval coverage.
- Outdoor temperature vs idle/off power scatter plot uses actual measured counter deltas and valid endpoint outdoor readings.
- Use historical head membership, both endpoint snapshots and recorded transitions; mixed/unknown intervals are not silently attributed to idle. New samples include expected head IDs and meter identity to catch incomplete membership and meter reassignment.
- Reuse existing telemetry and configuration schema; no HVAC control policy changes. Classifications are approximate reported-activity diagnostics, not verified compressor or heater runtime.
- Regression coverage for inactive/active/mixed states, short transitions, unknown membership, meter resets/switches and missing samples.

# 0.2.1 — overview measurements and layout polish

- Align form labels and controls; consistently sized text fields, select controls, and searchable entity pickers. Place expand/collapse chevrons inside the disclosure rows and correct singular setting counts.
- Add measured energy today to each outdoor heat pump card, with interval coverage/partial indicators. Reuse existing five-minute telemetry without a storage migration.
- Add average and median indoor temperature per heat pump, using current valid head readings and displaying valid/assigned coverage.
- Preserve the existing configuration, operating mode, and telemetry schema. No controller policy changes.
- Automated regression coverage for per-pump energy, zero versus missing data, midnight boundaries, indoor statistics, and frontend metric updates.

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
