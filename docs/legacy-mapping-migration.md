# Consolidating Climate Sensor Mapping (0.4.0)

This is a staged compatibility migration. **Installing 0.4.0 does not create
legacy numeric aliases, modify the old integration, or switch any head's
temperature source.** Existing sensor delivery can continue if its configured
action is verified against the owning ESPHome node. Keep the Zigbee Sensor
Monitor installed.

## 1. Back up and review while the old integration is running

* Make a normal Home Assistant backup (including custom integrations and
  registries). Also download a Climate Manager configuration backup; it does
  not back up the other integration.
* Install 0.4.0, restart Home Assistant and force-refresh the browser. Do not
  delete the old integration yet.
* Equipment → Legacy mapping migration → Review mappings and alias ownership.
  The table lists the conventional alias IDs (derived from the climate entity
  ID by removing a trailing `_climate`), live `source_entity_id` and explicit
  mapping. A differing explicit mapping is not overwritten.
* Select **Import missing physical mappings**, review and **Save changes**.
  This copies the current physical entity IDs into Climate Manager's configuration,
  not just a reference to the old alias. Check every temperature and humidity
  mapping, including unmatched aliases, before continuing. Add missing heads
  and map renamed/nonconventional aliases manually if necessary.
* Unmatched discovery is limited to conventional suffixes with a visible
  source_entity_id; compare the table to your old integration's actual list
  (including disabled/renamed entities). Do not assume an empty unmatched list
  proves complete migration. Nonconventional alias IDs are not automatically
  taken over in this release.

## 2. Verify API operation and configure the compatibility aliases

* Under each head's ESPHome sensor delivery section, the node is identified
  from its associated ESPHome config entry and DeviceInfo. Discoverable
  actions use the existing report_temperature/report_humidity contract.
  Choose Auto-discover (or the exact same action explicitly). Other node
  actions are blocked in the backend. A device that has not yet connected
  may show Device Unverified; refresh once connected. A node shared by
  multiple heads is blocked as ambiguous.
* Enable the master and per-head delivery as appropriate, then check fresh
  reports and actual ESPHome sensor values. The temperature source selector
  is a separate, confirmed, immediate device action, not a saved configuration
  change. The device may report its old selection briefly after a call.
* Stage legacy aliases for mapped heads (or enable per head), review, save.
  This opt-in allows Climate Manager to create numeric compatibility entities
  when their exact IDs become free. It will not overwrite registered entities
  or claim IDs with live states owned by others. Conflict is expected while
  the old integration owns the aliases. There is no automatic switch of
  legacy sources, no deletion and no registry editing.

## 3. Planned cutover

Exact entity IDs cannot be owned by both integrations at once. Plan a
maintenance window; keep heads on proven API delivery, thermostats, or
internal sensors during the cutover if possible. Existing legacy consumers
can experience a brief loss of state.

1. After confirming that every needed physical mapping is explicit and saved,
   disable the old Climate Sensor Mapping integration/entries and verify the
   old aliases are no longer active. If disabling is not supported, only
   remove the old entry after backing it up and verifying all mappings.
2. If old entity registry entries remain, open HA's entity list and verify
   their integration/ownership. Remove **only** the retired alias entries
   that are no longer active, not physical Sonoff sensors or the ESPHome
   entities. Do not edit .storage files. If an entity is still active or
   owned by a different integration, stop and resolve the conflict.
3. Climate Manager periodically retries the staged alias claim, or restart
   HA. Refresh the migration table. Verify exact alias IDs, ownership
   `Owned`, and the actual numeric states for each mapped channel. A
   wrong entity ID/conflict is not success; investigate before continuing.
4. Test any remaining legacy ESPHome head by choosing Room Temperature
   and checking its actual temperature. Check dashboards and automations.
   Only then retire/uninstall the old integration if it is still disabled.

The numeric aliases mirror physical HA sensor states, using Celsius internally
for temperature and percent for humidity, letting HA present the configured
temperature unit. They do not create artificial heartbeat reports or certify
radio freshness. API delivery still exclusively uses verified Zigbee reports,
as before. A missing physical reading makes the numeric alias unavailable.
The legacy path retains its own ESPHome timeout. Both paths use the same
explicit physical mapping after import; there is no need for another mapping.

## Rollback

Before enabling old aliases again, disable the Climate Manager legacy
alias switches and save; restart/reload Climate Manager to unload them.
Delete only the replacement alias registry entries after verifying they
belong to Climate Manager and no longer have live states. Restore/re-enable
the old integration from the backup, verify its exact entity IDs and
readings, then restore the head's source if needed. Leave the monitor intact.
Disabled aliases may remain registered; disabling isn't a registry deletion.
If either integration cannot reclaim an exact ID, use a maintenance window
and restore the HA backup instead of editing the registry database.
