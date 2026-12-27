"""Read-only, protocol-aware sensor resolution and freshness evaluation."""
from datetime import datetime
from math import isfinite
from .policy import number, to_f

MONITOR = "zigbee_sensor_monitor"
CLUSTERS = {"temperature": 1026, "humidity": 1029}

def epoch(value):
    try:
        if isinstance(value, datetime):
            return value.timestamp() if value.tzinfo else None
        if isinstance(value, str):
            return epoch(datetime.fromisoformat(value.replace("Z", "+00:00")))
    except (ValueError, OverflowError, OSError):
        pass
    return None

def age_minutes(stamp, now):
    # Require a plausible timestamp (allow a few seconds of clock skew).
    return max(0, now-stamp)/60 if stamp is not None and stamp <= now+5 else None

def monitor_index(entries, state):
    """Map a physical source to the actual registry entity, not its display name.

    Prefer exact ZHA IEEE/endpoint/cluster matching; the monitor source attribute
    also supports renamed and nonstandard source entities. Ambiguous matches
    never silently select an endpoint.
    """
    entries=list(entries)
    by_unique={(e.platform,e.unique_id):e.entity_id for e in entries}
    result={}
    for e in entries:
        if e.platform!=MONITOR or e.domain!="sensor" or not e.unique_id.endswith("-reported"):
            continue
        pieces=e.unique_id.rsplit("-",3)
        if len(pieces)!=4:continue
        ieee,ep,kind,_=pieces
        if kind not in CLUSTERS:continue
        try:endpoint=int(ep)
        except ValueError:continue
        s=state(e.entity_id)
        source=by_unique.get(("zha",f"{ieee}-{ep}-{CLUSTERS[kind]}"))
        attr=s.attributes.get("source_entity_id") if s else None
        source=source or (attr if isinstance(attr,str) and attr.startswith("sensor.") else None)
        row={"source":source,"monitor":e.entity_id,"kind":kind,"channel_key":(ieee,endpoint,kind),
             "activity":by_unique.get((MONITOR,f"{ieee}-last_seen")),
             "last_report":by_unique.get((MONITOR,f"{ieee}-{ep}-{kind}-last_report")),
             "interval":by_unique.get((MONITOR,f"{ieee}-{ep}-{kind}-report_interval")),
             "count":by_unique.get((MONITOR,f"{ieee}-{ep}-{kind}-report_count"))}
        if source:result.setdefault((source,kind),[]).append(row)
        result[(e.entity_id,kind)]=[row]
    return result

def measure(source, kind, state, index, now, stale):
    matches=index.get((source,kind),[])
    result={"source_entity":source,"monitor_entity":None,"basis":"ha_state","value":None,
            "age_minutes":None,"last_report":None,"status":"unmapped" if not source else "unavailable",
            "payload":"invalid","activity_entity":None,"interval_seconds":None,"report_count":None,"freshness_limit_minutes":stale}
    if len(matches)>1:
        return {**result,"basis":"zigbee_report","status":"ambiguous"}
    if matches:
        row=matches[0]; source=row["source"]; s=state(row["monitor"])
        result.update(source_entity=source,monitor_entity=row["monitor"],basis="zigbee_report",
                      activity_entity=row["activity"])
        for key, field in (("interval","interval_seconds"),("count","report_count")):
            ss=state(row[key]) if row[key] else None
            result[field]=number(ss.state) if ss else None
        last=state(row.get("last_report")) if row.get("last_report") else None
        stamp=epoch(s.attributes.get("last_valid_report")) if s else None
        stamp=stamp if stamp is not None else epoch(last.state) if last else None
        payload=s.attributes.get("report_payload") if s else None
        # Payload is atomic native C/% + epoch + session counter. Validate it
        # independently of the HA display unit or state update timestamps.
        try:
            ts,counter,val=payload.split(",")
            ts=float(ts); val=float(val); count=int(counter)
            if not isfinite(ts) or not isfinite(val) or count<1 or stamp is None or abs(ts-stamp)>0.01:
                raise ValueError("Invalid token")
            v=val*9/5+32 if kind=="temperature" else val
            if not (20<=v<=120 if kind=="temperature" else 0<=v<=100):
                raise ValueError("Out of range")
        except (AttributeError,TypeError,ValueError,OverflowError):
            v=None
        age=age_minutes(stamp,now)
        limit=number(s.attributes.get("freshness_timeout_seconds")) if s else None
        configured=number(row.get("monitor_limit_minutes"))
        limits=[stale]+([limit/60] if limit is not None and limit>0 else [])+([configured] if configured is not None and configured>0 else [])
        effective=min(limits)
        result.update(last_report=stamp,age_minutes=age,freshness_limit_minutes=effective)
        if age is None:
            result["status"]="awaiting_report" if stamp is None else "invalid"
        elif age>=effective:
            result["status"]="stale"
        elif not s or s.state in ("unknown","unavailable") or v is None:
            # Monitor may have a tighter freshness limit than Climate Manager.
            limit=number(s.attributes.get("freshness_timeout_seconds")) if s else None
            result["status"]="stale" if limit is not None and age*60>=limit else "unavailable"
        else:
            result.update(value=v,status="fresh",payload=payload)
        return result
    s=state(source) if source else None
    if not s:return result
    stamp=epoch(getattr(s,"last_reported",None) or s.last_updated)
    age=age_minutes(stamp,now)
    v=to_f(s.state,s.attributes.get("unit_of_measurement")) if kind=="temperature" else number(s.state)
    result.update(last_report=stamp,age_minutes=age)
    if age is None:result["status"]="unavailable"
    elif age>stale:result["status"]="stale"
    elif v is not None and (20<=v<=120 if kind=="temperature" else 0<=v<=100):
        result.update(value=v,status="fresh")
    # HA-only data remains usable for existing policy, but never masquerades as
    # a verified radio report in the ESPHome transport.
    return result

def activity(entity,state,now,stale):
    s=state(entity) if entity else None
    stamp=epoch(s.state) if s else None
    age=age_minutes(stamp,now)
    return {"entity":entity,"last_activity":stamp,"age_minutes":age,
            "status":("unknown" if age is None else "recent" if age<=stale else "quiet")}

def diagnosis(temp,hum,ta,ha):
    stale={"stale","unavailable","awaiting_report","invalid","ambiguous"}
    if temp["status"]=="fresh" and hum["status"]=="fresh" and not (temp.get("overdue") or hum.get("overdue")):return "measurements_fresh"
    if temp["basis"]!="zigbee_report" and hum["basis"]!="zigbee_report":return "ha_state_only"
    if (temp["status"] in stale or temp.get("overdue")) and ta["status"]=="recent" and ta["last_activity"] is not None and (temp["last_report"] is None or ta["last_activity"]>temp["last_report"]+1):
        return "temperature_missing_device_active"
    if (hum["status"] in stale or hum.get("overdue")) and ha["status"]=="recent" and ha["last_activity"] is not None and (hum["last_report"] is None or ha["last_activity"]>hum["last_report"]+1):
        return "humidity_missing_device_active"
    if (temp["status"] in stale or temp.get("overdue")) and ta["status"]=="quiet":return "temperature_missing_device_quiet"
    if (hum["status"] in stale or hum.get("overdue")) and ha["status"]=="quiet":return "humidity_missing_device_quiet"
    if temp.get("overdue") or hum.get("overdue"):return "report_overdue"
    return "check_measurements"
