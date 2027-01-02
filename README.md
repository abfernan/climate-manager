# Climate Manager

See [Recovery, command confirmation and analytics (0.5.0)](docs/recovery-and-inspection.md) for new settings, definitions, dashboard entity examples and upgrade checks.

A local, configurable control and analytics layer for multi-zone heat pump systems. It works with existing Home Assistant climate entities and temperature sensor mappings; it does not replace ESPHome or change its firmware.

**Version 0.5.1 adds an illustrated Help guide to the 0.5.0 controller and inspection features.** Open Help for searchable, numbered, read-only examples of the actual interface, definitions of statuses and calculations, and a complete settings reference. Example data is fictional, and the guide never controls equipment. The initial operating mode is Monitor Only, and all imported/new head units start disabled unless explicitly enabled. The release is not yet tested on a live Home Assistant installation. Use it to observe and validate policies before allowing setpoint writes. It is not equipment protection, a freeze-protection system, or a replacement for manufacturer controls.

## Install with HACS

The repository owner should publish the root of this project to a **public** GitHub repository, then create a tag/release named `v0.5.1`. Do not publish your household configuration, exported histories, database files, tokens or Home Assistant backups.

### First publish (Git and GitHub CLI)

Extract the ZIP into an empty folder. Open a terminal in that folder, with Python, Git and the GitHub CLI installed. Replace GITHUB_USERNAME with your username throughout.

```shell
gh auth login
python prepare_repository.py GITHUB_USERNAME
git init -b main
git add .
git commit -m "Climate Manager 0.2.2"
gh repo create GITHUB_USERNAME/climate-manager --public --source=. --remote=origin --push
gh release create v0.3.0 --title "Climate Manager 0.2.2" --notes-file CHANGELOG.md
```

The metadata preparation script only edits the manifest's documentation, issue tracker and code owner. It never logs in or uploads. Review the repository and select a license before public redistribution. Alternatively create an empty repository at https://github.com/new and upload the extracted contents while preserving the directory structure, then create a release using GitHub's Releases page. HACS requires the component to be in `custom_components/climate_manager/`, not nested one level deeper.

### Home Assistant

1. Open HACS, use the upper-right menu > Custom repositories.
2. Paste the GitHub repository URL, choose Integration, Add.
3. Find Climate Manager and download version 0.2.2.
4. Restart Home Assistant.
5. Settings > Devices & services > Add integration > Climate Manager.
6. Open **Climate Manager** in the Home Assistant sidebar (administrator only). If not visible, refresh your browser.

HACS reference: https://hacs.xyz/docs/faq/custom_repositories/ and https://hacs.xyz/docs/publish/integration/

### Upgrade from 0.1.x or 0.2.x

Before updating, download a private configuration backup and make a normal Home Assistant backup. Upload the new repository contents to your existing GitHub repository without removing its license; create release `v0.5.1`. Install the update through HACS and restart Home Assistant. Reload the browser. This release uses the same configuration schema and storage paths: do not delete or recreate the integration, and do not re-import the policy unless restoring a backup.

- **Equipment → Head assignments** shows individual and bulk assignment. Save, then check the Overview's connected-head counts. Missing physical associations are deliberately not guessed.
- Expand an indoor head to see room-specific approved presence sources, additional coverings and opening sensors. The room comes from Home Assistant, or use the room override. Existing selections remain visible for review. Floor names are discovered from HA unless overridden.
- An optional outdoor temperature override takes precedence; otherwise the integration looks for fresh built-in outdoor sensors belonging to assigned heads, then a configured weather entity. The Overview shows source and age. No fresh reading is displayed as unknown.
- **Settings → General → Appearance** defaults to Follow Home Assistant. Light and Dark are optional and saved with the configuration. Controller settings are grouped with searchable help. Environment and ERV lists use searchable selectors with explicit Add.
- **Data & History → Import configuration** offers Merge (keep existing matching records, import compatible missing records and additional telemetry entities) or Replace (replace the draft). Both are previewed and use Monitor Only; Save changes is still required. A merge does not overwrite your existing mappings or settings.
- Energy today shows sampled total heat-pump power and each compressor's measured consumption since local midnight using recorded cumulative-meter differences. Interval coverage identifies partial readings; an unavailable interval is never counted as zero. Existing compatible five-minute history is reused. It is not an estimate of per-room energy.
- **Overview → Energy by reported head activity** compares each heat pump's observed active, all-idle, all-off, idle + off, other, changed, and unknown energy. Choose Today, Yesterday, or Last 7 calendar days (including today). The table reports measured coverage and idle share of measured energy. Select a heat pump for mean interval power and a scatter plot of idle/off interval watts versus outdoor temperature. The plot needs valid outdoor readings at both endpoints.
- Attribution uses adjacent five-minute counter deltas, both historical head snapshots and recorded head transitions. Membership or configuration changes and insufficient evidence stay unknown; observed changes stay mixed. Known zero consumption is different from missing data. Old compatible telemetry is reused, but periods before head assignment or retained transitions may be incomplete; snapshot attribution is approximate, not a compressor-runtime measurement or a diagnosis of a particular heater. New snapshots record the meter identity and expected head IDs; known meter changes suppress counter subtraction.
- Each compressor shows the current unweighted average and median of fresh, accepted indoor temperatures from its assigned heads, in °F. Missing readings are excluded and the valid/assigned head count is shown. Uses the same physical-sensor and permitted internal-fallback rules as the controller.
- Background polling no longer replaces configuration drafts. The save response includes revision, assigned count, and server-side elapsed time. No measured performance claim is made for a live HA installation.

## Commissioning

1. Keep the controller in **Monitor Only**. Optionally import your separate private policy JSON in Data & History > Configuration backup > file selector. Review and save. Never add that JSON to Git.
2. Under Equipment, add each outdoor heat pump and associate actual head entities and floors. Choose its cumulative Wh/kWh and instantaneous W/kW sensors (e.g. SPAN). The integration must not operate a SPAN circuit breaker. Assign each head a Climate Profile and verify its physical temperature/humidity sensors. Existing mapping aliases are supported when they expose `source_entity_id`. Select the physical entity explicitly if the source cannot be resolved. Verify internal/standby/defrost/preheat flags.
3. Configure the Home State helper and its option mapping, or use local Home State. Configure weather and optional additional environment/ERV entities.
4. Inspect Profiles & Schedule, Special Schedules, and Settings. Each configurable setting includes a help description; global defaults can be overridden at profile and head levels for selected preferences. Profile and Special Schedule IDs stay stable despite display-name edits. Discover blinds and potential presence sensors in the head's area; approve presence sources before using them for control.
5. Use the Simulator to review policy outcomes for a chosen date, Home State, mode and occupancy. It previews desired setpoints, including heads not yet enabled; it is not a building thermodynamics or energy forecast.
6. Review live decisions and sensor freshness for several days in Monitor Only. Correct missing or stale physical readings, equipment metadata and compressor associations. Back up Home Assistant. Disable overlapping temperature automations only when ready to migrate.
7. For an initial live trial, enable management of **one** head, save, and explicitly select Managed. Watch setpoints and the real heat pump. Revert to Monitor Only or Paused if unexpected behavior occurs. Existing HVAC modes and power states remain unchanged in the pilot.

## Features and guardrails

- Editable daily schedule (default Wakeup 06:00, Daytime 09:00, Evening 17:00, Sleep 20:00), Home State, Climate Profiles and Special Schedules. All schedule temperatures are in °F; supported HA equipment units are converted using native min/max/step.
- Special Schedules have configurable names, profile associations, eligible Home States, priority, start/expiry and indefinite mode. Equal priority resolves by stable ID. Manual overrides are active-state-only, expire by duration and/or next schedule change, and may be cleared.
- Gradual demand-increasing recovery, with configurable threshold, step, interval and maximum recovery duration. A lower heating target or higher cooling target need not ramp. Large ramps pause on missing fresh physical/internal temperature when ramping is enabled. Fallback uses the climate temperature only if internal sensor use is explicitly confirmed and allowed. The ramp is a strategy to test, not a guarantee of energy savings.
- Command suppression on unknown state/mode, off/fan/auto/dry modes, unknown equipment limits, startup grace, equipment transition flags; serialized writes, confirmation checks and conservative detection of external setpoint changes. A failed/unconfirmed command blocks further writes until explicitly reconciled or configuration is saved. Manual detection is best effort with polling/echo suppression, not perfect attribution.
- Outdoor heat pump grouping and conflict display: Heat and Cool requests can coexist; heating/cooling HVAC actions provide an *inferred* prevailing mode, or Unknown if neither can be inferred. No compressor frequency needed. This release does not attempt a compressor mode changeover.
- Area-based discovery on startup, on request and at configurable intervals. Covers, opening sensors and occupancy telemetry; configurable inclusion. Occupancy cannot change a profile until approved.
- Local SQLite five-minute snapshots, transitions, decisions, hourly and daily summaries, retention controls, soft disk cap and size estimate. SPAN interval energy uses adjacent cumulative counter differences, not fake zeroes for missing/stale/reset data. Head readings are snapshots, not exact runtime allocation. Export in ZIP with CSV/JSON. Review exports for private household/occupancy information before sharing.
- Local configuration revisions (last 30), backup/import/export; restoration defaults to Monitor Only. Scheduled homecoming changes Home State to Active when Managed (the pilot does not run mode/power changes or adaptive recovery). Dates in browser-based pickers use browser local time; the policy follows HA's configured time zone. 
- Custom sidebar admin panel plus public Home Assistant actions (below). No modifications to existing climate entities, aliases, or Decluttering cards.

### Data retained across updates

Configuration, runtime and history use HA storage under `.storage/climate_manager.state`; telemetry is stored outside the installed component at `climate_manager/telemetry.sqlite3` within your HA configuration directory. Back up these files through normal HA backup, not Git. HACS replaces the integration code; schema migrations must be added and tested before future schema changes. No guaranteed downgrade compatibility. This version has schema 1.

### Public automation actions

All query actions return data. Example:

```yaml
actions:
  - action: climate_manager.get_heads
    data:
      profile: Guest Bedroom
    response_variable: guest_heads
  - action: climate_manager.get_head
    data:
      entity_id: climate.guest_bedroom_ac_climate
    response_variable: head
```

Queries: `get_heads` (profile, floor, pump, enabled, hvac_mode), `get_head`, `get_heat_pumps`, `get_heat_pump`, `get_profiles`, `get_floors`, `get_policy`, `get_special_schedules`, `get_health`, `simulate_policy`.

Controls: `set_home_state`, `activate_special_schedule`, `deactivate_special_schedule`, `set_manual_override`, `clear_manual_override`, `schedule_homecoming`, `reconcile`. See Developer Tools > Actions for input fields and `services.yaml`. User-initiated management requires an administrator.

## Roadmap (not included yet)

- Live HA compatibility and hardware acceptance testing, integration-level automated tests, HACS validation.
- Native entities/cards for decisions, ramping, health, floor compositions reusing the existing Decluttering template, and decision history. The sidebar already shows preliminary status and history.
- Explicit user-initiated compressor changeover that restores each head's original requested mode, with equipment-specific validation and rollback; never force it automatically.
- Expanded energy graphs with synchronized head timelines, thermal loss and inter-floor correlation models, solar/price-aware and demand-aware optimizations, adaptive recovery, suggestions and optional notifications. No automatic control of blinds or ventilation in this pilot. Certain future feature settings are marked reserved, not functional controls.
- Weekday/weekend/holiday schedules, richer analytics and migration tests. Future releases should preserve prior configuration and support HACS update workflow.

## Development checks

```shell
python -m unittest discover -s tests -v
python -m compileall -q custom_components
node --check custom_components/climate_manager/frontend/panel.js
node tests/test_panel.mjs
```

These checks cover standalone policy, equipment discovery, storage, source syntax and frontend draft/save callback regression logic using a minimal DOM adapter. Optional browser smoke test: install Playwright and Chromium, then run `python tests/frontend_smoke.py` (set CHROMIUM_PATH to a custom executable if needed). Visual rendering and live HA/HACS/equipment acceptance remain pending.

## v0.3.0 — report-aware sensor mappings

Existing head selections, profile assignments, settings, telemetry and operating
mode are preserved. Under Equipment, select the original physical temperature
and humidity sensors, or leave them blank to use the existing remote alias's
`source_entity_id`. Climate Manager discovers matching Zigbee Sensor Monitor
entities by registry identity (IEEE/endpoint/cluster) or the monitor's
`source_entity_id`. Renamed monitor entities are supported; ambiguous matches are
not guessed. No sensor remapping is required if existing physical selections are
correct. The existing remote-temperature/humidity integration and ESPHome numeric
aliases are not modified.

Overview and Equipment show separate measurement ages, true Zigbee report vs HA
state basis, linked monitor entity, last reporting interval, session report count,
and activity age for each measurement source. A separate 61-minute report-gap warning (configurable) flags a late Zigbee measurement without invalidating it. Humidity and device activity have
their own configurable limits (120 and 90 minutes by default); the existing
temperature freshness limit is unchanged. Device activity is only evidence of
connectivity. It never renews temperature/humidity timestamps. If a matching
monitor exists but is unavailable, Climate Manager does not substitute a fresh
HA entity timestamp; it uses its established internal fallback policy where
explicitly permitted. An otherwise unmonitored sensor retains the prior HA-state
freshness approach (not proof of a radio report). Both monitor and Climate Manager
freshness limits apply; the tighter one wins.

Five-minute head samples now include the independent measurement diagnostics,
so stale humidity is null rather than an old value. Report counts are monitor
session counts, not lifetime totals. No new Zigbee commands or polling are made.

### Optional ESPHome handoff (not automatically enabled)

For each head, two new text-valued HA sensor entities expose the report payload.
Find their actual entity IDs under Equipment → Resolved sensor mappings.
These are distinct from existing aliases and can coexist with them.
The state is `epoch_seconds,session_report_count,native_value`, where the
temperature is Celsius and humidity is percent. It changes even if a genuine
report has the same numeric value, but never adds a synthetic heartbeat. The
state is `invalid` when unavailable, stale, unmonitored, ambiguous or unmapped.
Payload entities are read-only, including in Monitor Only; no ESPHome or climate
service is called by this transport. A removed head's existing payload entities
become invalid and can be removed via HA once no longer needed.

Do not switch the head units to these entities until the receiver is updated
and tested. The ESPHome receiver must parse the payload as text, validate its
absolute UTC timestamp using a synchronized clock, reject expired/invalid data,
and not reset measurement age merely because an old payload is delivered again
after reconnect. It should pass the native Celsius value to the remote temperature
API and separately maintain the head-unit echo interval, bounded by the actual
measurement freshness limit. Existing input entities and firmware continue to work
unchanged until you explicitly migrate them. Start with one head in a controlled
test. No firmware was modified or compiled in this release.


## v0.3.1 — Sensors tab

Open **Sensors** for a read-only overview of every discovered Zigbee Sensor
Monitor measurement endpoint, including sensors not mapped to a head, plus any
explicitly mapped HA-only sources. The tab shows device metadata, battery and
RSSI/LQI if exposed in Home Assistant, measurement status and age, effective
freshness limit, activity age, latest interval, report count, head assignment
and the actual registered payload entity's valid/invalid state. Signal values
are last exposed values, not a radio scan. Reporting configuration is explicitly
not probed; the tab does not send Zigbee commands.

With telemetry enabled, the new diagnostics collect consecutive actual report
intervals, late/invalid report counts, average, median, max, nearest-rank P95/P99
and sampled freshness percentage for the latest 24 hours of this Climate Manager
session (bounded to 20,000 points per channel). No historical events are backfilled,
and stats restart after an integration reload/restart. Missing events and monitor
counter resets are not joined into an interval. Freshness percentage is the share
of observed controller evaluations that found a usable measurement, not exact
continuous time coverage. Report statistics are diagnostic and do not change
control. Monitor's configured freshness limit is applied even before its next
diagnostic refresh, at the next Climate Manager evaluation.

Upgrade sequence: keep existing ESPHome aliases untouched; install/upgrade
Climate Manager, verify the Sensors tab and per-head mappings, then separately
migrate a single ESPHome head to the new text payload subscription. Never point
the existing numeric ESPHome temperature sensor at the text payload entity.
Verify timestamp validation, invalid handling and external sensor fallback
before migrating the remaining heads. No new firmware is required to use the
Sensors tab. No existing HA numeric alias or ESPHome config is overwritten.


## v0.4.0 — Device-aware delivery and staged legacy mapping consolidation

See [the migration guide](docs/legacy-mapping-migration.md) before disabling
Climate Sensor Mapping. Installing this release leaves legacy aliases and
temperature source selections untouched. Equipment shows resolved mappings,
device-specific action discovery, live selector state and ownership preview.
Opt-in compatibility aliases can take over exact conventional entity IDs
after the previous owner releases them; the integration never removes old
registry entries automatically. No firmware changes are required for the
existing report_temperature/report_humidity API contract.

## v0.3.2 — Numeric ESPHome push

The optional text payload approach is superseded by direct numeric push.
Climate Manager checks the actual monitored report age and calls a selected
ESPHome `report_temperature` action with `current_temperature_C` (float)
and optionally `report_humidity` with `current_humidity_pct` (float).
No timestamp or sequence data is sent to the head. The relay pushes on real
reports (even unchanged values) or once every 60 s (five-second scheduler
resolution). The relay freshness cap defaults to 75 minutes; the tighter
measurement/monitor timeout wins. Missing/stale/unverified measurements stop
delivery. Service errors retry no faster than 15 seconds. Delivery state and
last successful service call are shown in Equipment and the Sensors tab and
included in head samples. A successful HA call is not proof of unit acceptance.

Master and per-head switches are both off by default, and no action is
automatically assigned. Monitor Only still prevents setpoint policy writes;
explicit enabled sensor delivery operates independently. Paused stops both.
Existing aliases and mappings remain unchanged. Restore disables the master.
The new settings are additive and existing configurations remain compatible.

See [ESPHome numeric-report migration](docs/esphome-sensor-push.md) for the
shared YAML edits and one-head migration and rollback procedure. No ESPHome
configuration has been compiled against your deployed firmware in this release.
