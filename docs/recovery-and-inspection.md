# Climate Manager 0.5.0: recovery and inspection

## Upgrade without losing configuration

Back up Home Assistant and download the private configuration from Data & History before upgrading. Install the new release through HACS and restart HA. Refresh the browser. Do not remove the integration or import an old configuration. The same storage paths, revision history and SQLite schema are used. New settings are filled with defaults only when absent. Existing assignments, operating mode and sensor delivery opt-ins are preserved.

For existing overrides created by old versions, use Resume schedule (per head) or Resume all schedules **after reviewing them**. The integration cannot establish retrospectively which old overrides were intentional, so it does not silently delete them.

For commissioning, Pause or Monitor Only if necessary, then enable managed control on one verified head. Avoid competing automations. The controller requests climate setpoints only; it does not change modes, switch circuits, or command compressor operation.

## Command confirmation and recovery

Settings → Controller settings → Command confirmation & retries:

| Setting | Default | Meaning |
|---|---:|---|
| Setpoint confirmation tolerance | 0.6°F | Absolute acceptable difference from the equipment-rounded command. A prior unchanged setpoint is not a valid acknowledgement unless it exactly matches the request. |
| Confirmation timeout | 120 s | Time before a pending request is considered unconfirmed. |
| Retries per batch | 2 | Additional attempts after the initial command. |
| Retry delay | 30 s | Earliest retry after failure; spacing may delay it. |
| Failure cooldown | 15 min | Pause after the initial retry batch is exhausted. |
| Additional retry batches | 1 | One further batch by default. After exhaustion the command is held, unless a late acknowledgement arrives or policy target changes. |
| Per-head command spacing | 300 s | Minimum interval between requests to the same head. |
| Group command spacing | 6 s | Minimum between requests to any head. |
| Manual override echo guard | 10 min | Window following a controller command where an unexplained report does not create a manual override. Pending/failed commands also suppress inferred overrides. |

The 0.26°F write deadband remains separate: a 0.5°F intentional setpoint move can still be sent. Actual commands quantize to the climate entity's supported range and step in the HA temperature unit. Acknowledgement tolerance is not a change to target temperature or the thermostat's comfort deadband. A successful service invocation is not itself equipment confirmation. The controller only considers a reported setpoint, so even an acknowledgement is not proof of physical heating/cooling.

A reported value sufficiently close to the requested temperature after a change confirms the command. Any controller request remains associated with a bounded lifecycle: pending → confirmed, or retry wait → cooldown → hold. A genuine external manual change while a command is unresolved may be suppressed; explicit overrides through the panel remain the reliable way to distinguish intent. Review the command requested/reported values before retrying.

**Evaluate now** evaluates policy, without clearing holds. **Retry failed commands** explicitly resets the failed batch; **Resume schedule** clears an override and recovery state for that head and allows failed-command reconciliation. **Resume all schedules** applies that to all heads; it does not deactivate Special Schedules.

## Recovery schedule

Gradual recovery settings include step size, threshold, interval, maximum time, enable flags by policy source, and intermediate reached tolerance (0.5°F). Choose one of four strategies:

- Interval elapsed (default, preserves the prior timing behavior).
- Intermediate setpoint reached within tolerance.
- Either of those.
- Both of those.

An initial heating step uses the higher of current setpoint and fresh observed room temperature as an anchor; cooling uses the lower. Apply the configured signed increment, bounded by the final target and rounded to the equipment-supported setpoint. Subsequent interval timing starts when the previous request is confirmed. A fresh room reading within the final threshold can allow the final target directly; maximum recovery duration also allows the final target if temperature is trustworthy. Lowering heating demand or raising the cooling target is immediate, subject to command spacing/confirmation. Large recovery with unknown room temperature pauses. Re-evaluation does not skip missed steps.

The Overview countdown is earliest eligibility, not a promise: confirmation, sensor freshness, standby/defrost/preheat, managed mode, and spacing can postpone a write. Recovery settings are inherited globally → profile → head. Existing clocks survive configuration saves, with the startup grace still applying to writes.

## Special Schedules and Homecoming

Active, Upcoming, Suspended and Inactive groups describe activation and Home State eligibility. The count of managed heads actually selecting a schedule can be lower when manual overrides or higher-priority schedules win. Start now or at a future local time; choose duration, specific expiry, or indefinite. Deactivation retains its policy. Extend a finite activation without restarting it. Homecoming takes an arrival time, pre-recovery lead time, optional eligible Special Schedule and its post-arrival expiry. It switches to Active at the chosen recovery start in Managed mode. Late or missed arrivals need review; no HVAC mode/power changes are sent.

## Inspect heat pump

Overview → energy activity analysis → Inspect heat pump → Load / refresh detailed graphs. Today's, yesterday's, or seven calendar days of stored five-minute records are available. Graphs use the same time range, identifying individual heads by historical assignments. Energy counter deltas are measured, not apportioned to individual heads. Gaps and resets are not zeros. Head activity is what HA reported, not a compressor operating-state sensor.

- **Active count:** reported heating or cooling heads, unknown if full membership/state is unavailable.
- **Temperature deficit:** heating max(0, setpoint − room); cooling max(0, room − setpoint); off = 0. Sum across heads. A missing or unsupported measurement invalidates the combined result.
- **Active deficit:** same sum for heating/cooling heads only.
- **Mean interval watts:** delta kWh × 3,600,000 / elapsed seconds. Instantaneous power is a distinct series.
- **Count groups:** sum energy and actual elapsed time for intervals without observed activity or membership changes. Excludes unknown head state. A five-minute sample cannot establish continuous operation on its own.
- **Capacity-weighted index:** weighted average of min(1, deficit / configured reference °F), multiplied by 100, weighted by each heat/cool head's optional nominal heating/cooling BTU/h capacity. This is an illustrative demand proxy, not actual output or the manufacturer's algorithm. Capacity must be configured for all heat/cool heads in the sampled membership. The current reference setting applies when viewing history. Historical capacities are taken from the sample.
- **Electrical load:** instantaneous watts compared with configurable running, low and high thresholds, optionally overridden per pump. Descriptive only.

The individual head chart overlays reported setpoint, policy target, room temperature and head current temperature where captured. The timeline lists send/confirmation/failure events with their recorded trigger. Older samples can show historical setpoints but not recovery trigger reasons that were not recorded before 0.5.0. Changes in a chart are not evidence of energy savings; temperature, weather, schedule, building loads, defrost and other factors confound comparisons.

CSV exports of the detailed inspection and timeline are local. They can reveal household activity; handle them privately. The inspection returns up to seven days of raw five-minute samples and 3,000 recent command events. The activity heatmap displays a sampled overview for long periods; use CSV for full detail.

## Native HA cards

The read-only policy sensor entity ID appears on each Overview head tile. Use it in card-mod templates alongside the existing climate entity. Example (replace sensor ID with the one shown for your head):

```jinja
{% set policy = 'sensor.climate_manager_family_room_ac_climate_policy' %}
{% if state_attr(policy, 'ramping') %}
  Recovery → {{ state_attr(policy, 'desired_f') | round(1) }}°F
  Next {{ state_attr(policy, 'next_f') | default('—', true) }}
{% endif %}
```

Other attributes include `setpoint_f`, `effective_f`, `next_at` (Unix seconds), `next_command_at`, `ramp_strategy`, `ramp_status`, `command_phase` and `override_expires`. No existing climate card or decluttering template is automatically edited.

## Boundaries

This release does not implement direct outdoor mode flipping, automated efficiency learning, thermal interaction models, notifications, a reusable native floor card or calendar integration. The panel and policies are not a safety system. Local standalone tests and frontend regressions do not replace live HA commissioning on your exact ESPHome devices.
