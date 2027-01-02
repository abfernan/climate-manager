# ESPHome numeric-report migration

Use one head first. These are **merge instructions**, not a complete device
configuration. Preserve your ESPHome node name, existing API encryption,
UART, climate and select configuration. The identifiers shown are examples;
use the actual sensor IDs from your deployed common YAML package.

## 1. Temperature input

Replace the existing `platform: homeassistant` external temperature source
with a template sensor, retaining its existing ID and name (shown below as
`remote_temperature` and Remote Temperature). Remove the old HA entity_id and
Fahrenheit-to-Celsius filter: the incoming service variable is already Celsius.
Keep all unrelated sensor entries. This avoids the old subscription competing
with the push path.

```yaml
sensor:
  - platform: template
    id: remote_temperature
    name: "Remote Temperature"
    device_class: temperature
    unit_of_measurement: "°C"
    state_class: measurement
    update_interval: never
    accuracy_decimals: 2
```

Make sure this sensor ID is in the existing `temperature_source.sources` list
of your mitsubishi_itp select. Select the matching source in the head's HA
temperature-source selector, not an internal or old remote sensor.

## 2. Numeric ESPHome action

Merge the following action into your existing `api:` block. Do NOT create
a second api block or remove encryption. If you already have an actions or
services list, merge with the existing list; do not create duplicate YAML keys.
Modern ESPHome uses `actions`; older releases support `services` and
`service:` instead of `action:`. Use the form supported by your installed ESPHome.

```yaml
api:
  actions:
    - action: report_temperature
      variables:
        current_temperature_C: float
      then:
        - sensor.template.publish:
            id: remote_temperature
            state: !lambda 'return current_temperature_C;'
```

For a node named guest-bedroom-ac, Home Assistant will normally expose
`esphome.guest_bedroom_ac_report_temperature`. Confirm the actual action
in Developer Tools > Actions. Test one known plausible reading (e.g. 20 °C)
before enabling Climate Manager's periodic delivery:

```yaml
action: esphome.guest_bedroom_ac_report_temperature
data:
  current_temperature_C: 20.0
```

The device template sensor should become 20 °C. Repeat the same call and check
the mUART debug logs: the source input timeout must renew even for the same
numeric value. Do not rely on HA displayed timestamp alone.

## 3. Timeouts

Update your shared defaults, confirming that the actual mUART
`temperature_source` uses both substitutions:

```yaml
substitutions:
  temperature_echo_interval: 60s
  temperature_timeout: 5min
```

Keep any other substitutions and per-device settings. The timeout applies to the
selected source, so do not shorten it on un-migrated nodes still relying on the
old infrequent HA subscription. Test one head's override first. The head may
fall back to internal temperature during the flash or before first successful push;
restore your prior config if needed. The 5-minute timeout is measured since
last received input, not physical measurement age. 75 minutes plus at most
roughly 5 minutes of the watchdog under normal operation, not 75 + 90.

## Optional humidity

If your existing firmware consumes a Home Assistant remote humidity numeric
sensor, replace its platform with template (keep existing id/name and other
consumer references). No assumption is made that a Mitsubishi head can use a
remote humidity value directly for control; this is numeric telemetry for the
existing consumer.

```yaml
sensor:
  - platform: template
    id: remote_humidity
    name: "Remote Humidity"
    device_class: humidity
    unit_of_measurement: "%"
    state_class: measurement
    update_interval: never

api:
  actions:
    - action: report_humidity
      variables:
        current_humidity_pct: float
      then:
        - sensor.template.publish:
            id: remote_humidity
            state: !lambda 'return current_humidity_pct;'
```

Merge the sensor and action into existing lists. Leave humidity action blank
in Climate Manager if not configured or not needed. ESPHome temperature source
watchdog does not necessarily clear a separate template humidity display; the
HA monitor and Climate Manager still mark stale humidity unavailable and stop
pushing. Do not assume mUART has a humidity watchdog without testing.

## Climate Manager

1. Upgrade to v0.4.0; existing numeric and diagnostic aliases are untouched unless you explicitly stage migration. See [legacy mapping migration](legacy-mapping-migration.md).
2. In Equipment, assign the original physical sensors explicitly for the test head.
3. Select Auto-discover or the verified per-head temperature action (optional humidity action).
4. Enable sensor delivery for that head. Enable the master in Settings >
   ESPHome sensor delivery. Save. Monitor Only allows this explicit sensor
   delivery but still prevents setpoint writes. Paused stops both.
5. Confirm status Delivering, service-call timestamp advancing about every 60s,
   and the log shows received same-value inputs. A successful HA service call
   doesn't prove the head accepted the temperature; verify separately.
6. Temporarily disable sensor delivery and verify mUART falls back after its 5m
   input timeout. Re-enable and confirm external temperature resumes.
7. Roll out to other heads one at a time. Set monitor freshness to 75 min as
   desired; the relay has its own 75-minute cap regardless.

The relay sends only verified live Zigbee report measurements. It will not
send HA-state-only or internal fallback values. No text payload is required.
Existing optional text diagnostic entities remain for backwards compatibility;
they are not used by the numeric push. Direct delivery is disabled by default.
