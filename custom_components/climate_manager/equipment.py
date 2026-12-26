"""Pure equipment association and outdoor sensor selection helpers."""
from __future__ import annotations

from math import isfinite
from statistics import mean, median

def members(config, pump_id):
    return [h for h in config["heads"] if h.get("pump") == pump_id]

def effective_area(head, inventory):
    item = inventory.get(head["entity_id"], {})
    return head.get("area_id") or item.get("area_id")

def effective_floor(head, inventory):
    if head.get("floor"):return head["floor"]
    if head.get("area_id"):
        floor=next((e.get("floor_name") for e in inventory.values() if e.get("area_id")==head["area_id"] and e.get("floor_name")),None)
        if floor:return floor
    return inventory.get(head["entity_id"], {}).get("floor_name") or ""

def room_candidates(head, inventory):
    area = effective_area(head, inventory)
    result = {"occupancy_entities": [], "cover_entities": [], "opening_entities": []}
    if not area:
        return result
    for e in inventory.values():
        if e.get("area_id") != area:
            continue
        if e["domain"] == "cover" and e.get("device_class") not in ("garage", "door", "gate", "damper"):
            result["cover_entities"].append(e["entity_id"])
        elif e["domain"] == "binary_sensor":
            dc = e.get("device_class")
            if dc in ("occupancy", "presence", "motion"):
                result["occupancy_entities"].append(e["entity_id"])
            elif dc in ("window", "door", "opening"):
                result["opening_entities"].append(e["entity_id"])
    return result

def outdoor_candidates(config, pump, inventory):
    """Prefer explicit sensor, then outdoor sensor of assigned heads only."""
    seen = set()
    def add(entity, kind):
        if entity and entity not in seen:
            seen.add(entity)
            return entity, kind
        return None
    explicit = add(pump.get("outdoor_entity"), "configured")
    if explicit:
        yield explicit
    heads = members(config, pump["id"])
    for h in heads:
        base = h["entity_id"].removeprefix("climate.").removesuffix("_climate")
        candidate = add(f"sensor.{base}_outdoor_temperature", "built_in")
        if candidate:
            yield candidate
    devices = {inventory.get(h["entity_id"], {}).get("device_id") for h in heads} - {None, ""}
    for e in sorted(inventory.values(), key=lambda x: x["entity_id"]):
        name = (e["entity_id"] + " " + e.get("name", "")).lower().replace("_", " ")
        if e.get("device_id") in devices and e["domain"] == "sensor" and ("outdoor" in name or "outside" in name) and (e.get("device_class") == "temperature" or e.get("unit") in ("°F", "°C")):
            candidate = add(e["entity_id"], "built_in")
            if candidate:
                yield candidate
    weather = add(config.get("weather_entity"), "weather")
    if weather:
        yield weather

def select_outdoor(candidates, reader):
    """reader(entity, kind) returns a fresh Fahrenheit value and age, or None."""
    for entity, kind in candidates:
        value, age = reader(entity, kind)
        if value is not None:
            return {"outdoor_f": value, "outdoor_source": entity, "outdoor_source_kind": kind, "outdoor_age_minutes": age}
    return {"outdoor_f": None, "outdoor_source": None, "outdoor_source_kind": "unavailable", "outdoor_age_minutes": None}


def indoor_statistics(readings):
    """One current, accepted Fahrenheit reading per assigned head; missing is not zero."""
    values = list(readings)
    valid = [v for v in values if isinstance(v, (int, float)) and not isinstance(v, bool) and isfinite(v)]
    return {
        "indoor_avg_f": mean(valid) if valid else None,
        "indoor_median_f": median(valid) if valid else None,
        "indoor_valid_count": len(valid),
        "indoor_head_count": len(values),
    }
