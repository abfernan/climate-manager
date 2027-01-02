"""Pure policy / validation functions. Canonical policy temperatures are Fahrenheit."""
from __future__ import annotations
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import math
import re
from uuid import uuid4

SCHEMA = 1
PERIODS = [
    {"id":"wakeup","name":"Wakeup","start":"06:00"},
    {"id":"daytime","name":"Daytime","start":"09:00"},
    {"id":"evening","name":"Evening","start":"17:00"},
    {"id":"sleep","name":"Sleep","start":"20:00"},
]
# Generic starter values; household-specific schedules are imported separately.
PROFILES = [
    ("adu","ADU",[68,68,70,66,65,60],[75,76,75,75,80,85],70,74),
    ("basement","Basement",[68,68,70,66,65,60],[75,76,75,75,80,85],70,74),
    ("living_area","Living Area",[70,68,70,66,65,60],[75,76,75,76,80,85],70,74),
    ("office","Office",[70,70,68,66,65,60],[75,74,75,76,80,85],70,74),
    ("guest_bedroom","Guest Bedroom",[68,68,70,66,65,60],[76,76,75,74,80,85],70,74),
    ("kids_bedroom","Kids Bedroom",[70,68,70,66,65,60],[75,76,75,74,80,85],70,74),
    ("master_bedroom","Master Bedroom",[70,68,70,66,65,60],[75,76,75,74,80,85],70,74),
]
SETTINGS = {
    "evaluation_seconds":30,"startup_grace_seconds":90,"command_spacing_seconds":6,
    "confirmation_tolerance_f":0.6,"confirmation_timeout_seconds":120,"command_retry_count":2,
    "command_retry_seconds":30,"command_cooldown_minutes":15,"command_cooldown_retries":1,
    "per_head_spacing_seconds":300,"manual_echo_minutes":10,
    "manual_detection":True,"manual_duration_minutes":120,"manual_next_schedule":False,
    "manual_cancel_on_away":True,"manual_reset_expiry":True,
    "ramp_enabled":True,"ramp_threshold_f":3,"ramp_step_f":2,"ramp_interval_minutes":30,
    "ramp_max_minutes":240,"ramp_allow_internal":True,"ramp_strategy":"time","ramp_reached_tolerance_f":0.5,
    "demand_reference_f":4,"compressor_running_w":200,"compressor_low_w":800,"compressor_high_w":2000,
    "ramp_on_schedule":True,"ramp_on_occupancy":True,"ramp_on_special":True,"ramp_on_home_state":True,
    "stale_minutes":120,"humidity_stale_minutes":120,"activity_stale_minutes":90,"report_gap_warning_minutes":61,"occupancy_grace_minutes":30,"meter_stale_minutes":30,
    "sensor_push_master":False,"sensor_push_interval_seconds":60,"sensor_push_freshness_minutes":75,"sensor_push_on_report":True,
    "telemetry_enabled":True,"occupancy_telemetry":True,"weather_telemetry":True,
    "cover_telemetry":True,"energy_telemetry":True,"erv_telemetry":True,
    "retention_5m_days":90,"retention_hourly_days":730,"retention_events_days":90,
    "storage_limit_mb":1024,"discovery_hours":24,"notification_enabled":False,
    "adaptive_recovery_enabled":False,"demand_management_enabled":False,
}
OVERRIDES = ("ramp_enabled","ramp_threshold_f","ramp_step_f","ramp_interval_minutes",
             "ramp_max_minutes","ramp_allow_internal","stale_minutes","humidity_stale_minutes","activity_stale_minutes","report_gap_warning_minutes","occupancy_grace_minutes",
             "manual_duration_minutes","manual_next_schedule","manual_detection","manual_reset_expiry",
             "sensor_push_interval_seconds","sensor_push_freshness_minutes","sensor_push_on_report",
             "confirmation_tolerance_f","confirmation_timeout_seconds","command_retry_count","command_retry_seconds",
             "command_cooldown_minutes","command_cooldown_retries","per_head_spacing_seconds","manual_echo_minutes",
             "ramp_strategy","ramp_reached_tolerance_f")
def default_config():
    profiles=[]
    ids=[p["id"] for p in PERIODS]+["standby","hibernate"]
    for pid,name,h,c,oh,oc in PROFILES:
        profiles.append({"id":pid,"name":name,"heat":dict(zip(ids,h)),"cool":dict(zip(ids,c)),
                         "occupancy":{"enabled":pid in ("guest_bedroom","kids_bedroom","master_bedroom"),
                                      "periods":["daytime"],"heat":oh,"cool":oc},"overrides":{}})
    specials=[]
    for sid,name,pid,h,c,duration,states in [
        ("guests_staying","Guests Staying","guest_bedroom",[70,70,70,68],[74,72,72,70],4320,["active"]),
        ("adu_occupied","ADU Occupied","adu",[70,70,70,68],[74,72,72,70],4320,["active","standby","hibernate"]),
        ("game_media","Game/Media Room Use","basement",[72]*4,[72]*4,360,["active"]),
    ]:
        specials.append({"id":sid,"name":name,"profiles":[pid],"states":states,"priority":50,
            "default_minutes":duration,"heat":dict(zip(ids[:4],h)),"cool":dict(zip(ids[:4],c))})
    return {"schema":SCHEMA,"revision":0,"operating_mode":"monitor",
            "home_state":"active","home_state_entity":"","home_options":{"active":"Active","standby":"Standby","hibernate":"Hibernate"},
            "sidebar_title":"Climate Manager","sidebar_icon":"mdi:thermometer-auto","appearance":"ha",
            "periods":deepcopy(PERIODS),"profiles":profiles,"specials":specials,
            "pumps":[],"heads":[],"weather_entity":"","environment_entities":[],"erv_entities":[],
            "settings":deepcopy(SETTINGS)}
def number(x):
    if isinstance(x,bool): return None
    try:
        f=float(x)
        return f if math.isfinite(f) else None
    except (ValueError,TypeError,OverflowError): return None

def to_f(value,unit):
    x=number(value)
    if x is None:return None
    if unit in ("°F","F"):return x
    if unit in ("°C","C"):return x*9/5+32
    return None
def from_f(f,unit):
    return f if unit in ("°F","F") else (f-32)*5/9 if unit in ("°C","C") else None

def minute(s):
    if not isinstance(s,str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d",s):raise ValueError("Time must be HH:MM")
    h,m=map(int,s.split(":"));return h*60+m

def period_for(config,dt):
    m=dt.hour*60+dt.minute
    periods=sorted(config["periods"],key=lambda p:minute(p["start"]))
    return next((p for p in reversed(periods) if minute(p["start"])<=m),periods[-1])

def next_boundary(config,dt):
    # Evaluate real local minutes forward to handle DST skipped/repeated time.
    initial=period_for(config,dt)["id"]
    u=dt.astimezone(timezone.utc).replace(second=0,microsecond=0)
    for i in range(1, 2*24*60+1):
        n=(u+timedelta(minutes=i)).astimezone(dt.tzinfo)
        if period_for(config,n)["id"]!=initial:return n.timestamp()
    return None

def by_id(items,ident):
    return next((p for p in items if p["id"]==ident),None)

def effective_settings(config,head):
    p=by_id(config["profiles"],head.get("profile"))
    return {**config["settings"],**(p or {}).get("overrides",{}),**head.get("overrides",{})}

def resolve(config,head,mode,home_state,dt,occupied,active,override=None):
    period=period_for(config,dt)
    profile=by_id(config["profiles"],head.get("profile"))
    result={"period":period["id"],"period_name":period["name"],"home_state":home_state,
            "profile":profile["id"] if profile else None,"desired_f":None,"source":"unmanaged","reason":"Head is not managed"}
    if not head.get("enabled") or not profile:return result
    if mode not in ("heat","cool"):
        return {**result,"source":"unsupported_mode","reason":"Off or unsupported HVAC mode is preserved"}
    if home_state not in ("active","standby","hibernate"):
        return {**result,"source":"unknown_home_state","reason":"Home State unavailable or unmapped"}
    if override and home_state=="active" and override.get("mode")==mode and (override.get("expires") is None or override["expires"]>dt.timestamp()):
        return {**result,"desired_f":override["target_f"],"source":"manual","reason":"Manual override"}
    eligible=[]
    for s in config["specials"]:
        a=active.get(s["id"])
        if a and a["start"]<=dt.timestamp() and (a.get("end") is None or a["end"]>dt.timestamp()) and profile["id"] in s["profiles"] and home_state in s["states"]:
            eligible.append(s)
    if eligible:
        # Stable identifier tie-break, never insertion order.
        s=sorted(eligible,key=lambda a:(-a["priority"],a["id"]))[0]
        return {**result,"desired_f":s[mode][period["id"]],"source":"special","reason":s["name"],
                "special_id":s["id"],"conflict":len(eligible)>1,"competing_specials":[a["id"] for a in eligible]}
    if home_state!="active":
        return {**result,"desired_f":profile[mode][home_state],"source":"home_state","reason":config["home_options"][home_state]}
    occ=profile.get("occupancy",{})
    if occupied is True and occ.get("enabled") and period["id"] in occ["periods"]:
        return {**result,"desired_f":occ[mode],"source":"occupancy","reason":"Occupancy comfort"}
    return {**result,"desired_f":profile[mode][period["id"]],"source":"schedule","reason":period["name"]}

def command_confirmed(reported_f, requested_f, tolerance_f):
    """Compare actual reported setpoint with the command, in Fahrenheit."""
    a,b,t=map(number,(reported_f,requested_f,tolerance_f))
    return a is not None and b is not None and t is not None and abs(a-b)<=t+1e-9

def ramp_plan(mode,desired,current,room,now,settings,previous=None,source="schedule",source_changed=False):
    """One planned step only; minimum dispatch spacing applies independently."""
    if current is None or desired is None:
        return {"next_f":None,"ramping":False,"status":"missing_setpoint","trigger":"missing_setpoint"}
    direction=1 if mode=="heat" else -1
    demand=(desired-current)*direction
    def direct(reason):
        return {"next_f":desired,"planned_f":desired,"ramping":False,"status":"immediate","trigger":reason}
    if demand<=0.05:return direct("demand_reduction_or_at_target")
    if not settings["ramp_enabled"] or source=="manual":return direct("manual_override" if source=="manual" else "recovery_disabled")
    trigger={"schedule":"ramp_on_schedule","occupancy":"ramp_on_occupancy","special":"ramp_on_special","home_state":"ramp_on_home_state"}.get(source)
    if trigger and not settings.get(trigger,True):return direct("trigger_disabled")
    same=bool(previous and previous.get("target_f")==desired and previous.get("mode")==mode)
    threshold=settings["ramp_threshold_f"]
    interval=settings["ramp_interval_minutes"]*60
    last_step=previous.get("last_step_at",previous.get("next_at",now)-interval) if same else now
    started=previous["started"] if same else now
    next_at=last_step+interval if same else now
    base={"target_f":desired,"mode":mode,"started":started,"last_step_at":last_step,"next_at":next_at}
    if room is None:
        if same or demand>threshold:
            return {**base,"next_f":None,"planned_f":None,"ramping":True,"status":"waiting_for_fresh_temperature","trigger":"sensor_unavailable"}
        return direct("small_change")
    if (desired-room)*direction<=threshold:return direct("within_final_threshold")
    if not same and demand<=threshold:return direct("small_change")
    if same and now-started>=settings["ramp_max_minutes"]*60:
        return {**direct("recovery_timeout"),"status":"recovery_timeout_final"}
    anchor=max(current,room) if direction==1 else min(current,room)
    step=anchor+direction*settings["ramp_step_f"]
    planned=min(desired,step) if direction==1 else max(desired,step)
    reached=(current-room)*direction<=settings.get("ramp_reached_tolerance_f",0.5)
    elapsed=now>=next_at
    strategy=settings.get("ramp_strategy","time")
    ready=not same or {"time":elapsed,"temperature":reached,"either":elapsed or reached,"both":elapsed and reached}[strategy]
    if not ready:
        return {**base,"next_f":None,"planned_f":planned,"ramping":True,"status":"waiting_interval" if strategy=="time" or (strategy=="both" and not elapsed) else "waiting_room_temperature","trigger":"waiting","interval_elapsed":elapsed,"intermediate_reached":reached}
    reason="initial_recovery" if not same else "interval_and_temperature" if elapsed and reached and strategy in ("either","both") else "intermediate_reached" if reached and strategy in ("temperature","either") and not (elapsed and strategy=="either") else "interval_elapsed"
    return {**base,"next_f":planned,"planned_f":planned,"ramping":abs(planned-desired)>0.05,"status":"step","trigger":reason,
            "last_step_at":now,"next_at":now+interval,"interval_elapsed":elapsed,"intermediate_reached":reached}

def equipment_target(f,unit,lo,hi,step):
    """Quantize in equipment/HA native units; reject missing equipment bounds."""
    native=from_f(f,unit);lo=number(lo);hi=number(hi);step=number(step)
    if native is None or lo is None or hi is None or step is None or hi<lo or step<=0:return None
    bounded=min(hi,max(lo,native))
    value=lo+round((bounded-lo)/step)*step
    return round(min(hi,max(lo,value)),4)

def assert_id(s):
    if not isinstance(s,str) or not re.fullmatch(r"[a-z0-9_]{1,100}",s):raise ValueError("IDs must use lowercase letters, numbers and underscores")
def assert_entity(s,domain=None,optional=True):
    if not s and optional:return
    if not isinstance(s,str) or not re.fullmatch(r"[a-z0-9_]+\.[a-z0-9_]+",s) or (domain and not s.startswith(domain+".")):
        raise ValueError(f"Invalid entity: {s}")
def assert_temp(v):
    if number(v) is None or not 45<=float(v)<=95 or not isinstance(v,(int,float)):raise ValueError("Policy temperature must be a number from 45 to 95°F")
def validate_settings(s,partial=False):
    bounds={"evaluation_seconds":(15,300),"startup_grace_seconds":(30,600),"command_spacing_seconds":(3,60),
      "confirmation_tolerance_f":(0.1,1.5),"confirmation_timeout_seconds":(30,600),"command_retry_count":(0,5),
      "command_retry_seconds":(10,600),"command_cooldown_minutes":(5,1440),"command_cooldown_retries":(0,3),
      "per_head_spacing_seconds":(30,1800),"manual_echo_minutes":(2,60),"ramp_reached_tolerance_f":(0.1,2),
      "demand_reference_f":(0.5,15),"compressor_running_w":(20,5000),"compressor_low_w":(20,20000),"compressor_high_w":(20,30000),
      "manual_duration_minutes":(0,10080),"ramp_threshold_f":(1,15),"ramp_step_f":(1,5),"ramp_interval_minutes":(5,180),
      "ramp_max_minutes":(30,1440),"stale_minutes":(5,1440),"humidity_stale_minutes":(5,1440),"activity_stale_minutes":(5,1440),"report_gap_warning_minutes":(5,1440),"occupancy_grace_minutes":(0,240),"meter_stale_minutes":(5,1440),
      "retention_5m_days":(1,730),"retention_hourly_days":(1,3650),"retention_events_days":(1,730),
      "storage_limit_mb":(64,10000),"discovery_hours":(1,168),"sensor_push_interval_seconds":(15,240),"sensor_push_freshness_minutes":(5,1440)}
    for k,v in s.items():
        if k not in SETTINGS or (partial and k not in OVERRIDES):raise ValueError(f"Unknown setting: {k}")
        if k=="ramp_strategy":
            if v not in ("time","temperature","either","both"):raise ValueError("Invalid recovery advancement strategy")
        elif isinstance(SETTINGS[k],bool):
            if not isinstance(v,bool):raise ValueError(f"{k} must be true or false")
        elif k in bounds:
            a,b=bounds[k]
            if isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v) or not a<=v<=b:raise ValueError(f"{k} must be between {a} and {b}")
    if not partial and set(s)!=set(SETTINGS):raise ValueError("Incomplete settings")
    if not partial and not s["compressor_running_w"]<=s["compressor_low_w"]<=s["compressor_high_w"]:raise ValueError("Power thresholds must be ordered: running ≤ low ≤ high")
    for key in ("command_retry_count","command_cooldown_retries"):
        if key in s and int(s[key])!=s[key]:raise ValueError(f"{key} must be a whole number")

def validate_config(c):
    if not isinstance(c,dict) or c.get("schema")!=SCHEMA:raise ValueError("Unsupported configuration schema")
    if c.get("appearance","ha") not in ("ha","light","dark"):raise ValueError("Invalid appearance")
    if c.get("operating_mode") not in ("monitor","paused","managed"):raise ValueError("Invalid controller mode")
    if c.get("home_state") not in ("active","standby","hibernate"):raise ValueError("Invalid Home State")
    if set(c["home_options"])!={"active","standby","hibernate"} or len(set(c["home_options"].values()))!=3:raise ValueError("Home State option mappings must be distinct")
    assert_entity(c.get("home_state_entity"),"input_select")
    # Additive migration for v0.2.x backups and saved configs. Preserve legacy choices.
    for k in ("humidity_stale_minutes","activity_stale_minutes","report_gap_warning_minutes","sensor_push_master","sensor_push_interval_seconds","sensor_push_freshness_minutes","sensor_push_on_report","confirmation_tolerance_f","confirmation_timeout_seconds","command_retry_count","command_retry_seconds","command_cooldown_minutes","command_cooldown_retries","per_head_spacing_seconds","manual_echo_minutes","ramp_strategy","ramp_reached_tolerance_f","demand_reference_f","compressor_running_w","compressor_low_w","compressor_high_w"):
        c["settings"].setdefault(k, SETTINGS[k])
    validate_settings(c["settings"])
    for field in ("periods","profiles","specials","pumps","heads"):
        items=c[field]
        if not isinstance(items,list) or len(items)>200:raise ValueError(f"Invalid {field}")
        ids=[]
        for item in items:
            assert_id(item["id"]);ids.append(item["id"])
            if not isinstance(item.get("name"),str) or not item["name"].strip() or len(item["name"])>120:raise ValueError(f"Invalid name in {field}")
        if len(ids)!=len(set(ids)):raise ValueError(f"Duplicate IDs in {field}")
    if not c["periods"] or len(c["periods"])>24:raise ValueError("Require 1-24 schedule periods")
    pids={x["id"] for x in c["periods"]}
    if pids&{"standby","hibernate"}:raise ValueError("Reserved period ID")
    starts=[minute(x["start"]) for x in c["periods"]]
    if len(starts)!=len(set(starts)):raise ValueError("Duplicate schedule start times")
    profiles={p["id"] for p in c["profiles"]};pumps={p["id"] for p in c["pumps"]}; heads=set()
    for p in c["profiles"]:
        for mode in ("heat","cool"):
            if set(p[mode])!=pids|{"standby","hibernate"}:raise ValueError(f"{p['name']}: every period and away state needs a temperature")
            for v in p[mode].values():assert_temp(v)
        o=p["occupancy"]
        if not isinstance(o["enabled"],bool) or not set(o["periods"])<=pids:raise ValueError("Invalid occupancy configuration")
        assert_temp(o["heat"]);assert_temp(o["cool"]);validate_settings(p.get("overrides",{}),True)
    for s in c["specials"]:
        s.setdefault("icon","mdi:calendar-star")
        if not isinstance(s["icon"],str) or not re.fullmatch(r"mdi:[a-z0-9-]+",s["icon"]):raise ValueError("Special Schedule icon must be an MDI icon name")
        if not s["profiles"] or not set(s["profiles"])<=profiles:raise ValueError(f"{s['name']}: select valid profiles")
        if not s["states"] or not set(s["states"])<={"active","standby","hibernate"}:raise ValueError("Invalid special schedule states")
        if type(s["priority"]) is not int or not 0<=s["priority"]<=1000:raise ValueError("Priority must be 0-1000")
        if number(s["default_minutes"]) is None or not 0<=s["default_minutes"]<=525600:raise ValueError("Invalid duration (0 means indefinite)")
        for mode in ("heat","cool"):
            if set(s[mode])!=pids:raise ValueError("Special schedule temperatures must cover all periods")
            for v in s[mode].values():assert_temp(v)
    used_meters=set()
    for p in c["pumps"]:
        values=[p.get(k) if p.get(k) is not None else c["settings"][k] for k in ("compressor_running_w","compressor_low_w","compressor_high_w")]
        if any(number(v) is None or isinstance(v,bool) or not isinstance(v,(int,float)) or v<20 or v>30000 for v in values) or not values[0]<=values[1]<=values[2]:raise ValueError("Invalid pump power thresholds")
        for f in ("power_entity","energy_entity","outdoor_entity"):assert_entity(p.get(f),"sensor")
        meter=p.get("energy_entity")
        if meter and meter in used_meters:raise ValueError("Energy meter assigned to more than one heat pump")
        if meter:used_meters.add(meter)
    used_actions=set()
    for h in c["heads"]:
        for cap in ("rated_heat_btu_h","rated_cool_btu_h"):
            v=h.get(cap)
            if v is not None and (not isinstance(v,(int,float)) or number(v) is None or not 1000<=v<=100000):raise ValueError("Rated head capacity must be 1000–100000 BTU/h, or blank")
        assert_entity(h["entity_id"],"climate",False)
        if h["entity_id"] in heads:raise ValueError("Climate entity assigned twice")
        heads.add(h["entity_id"])
        if h.get("profile") not in profiles or h.get("pump","") not in pumps|{""}:raise ValueError(f"{h['name']}: invalid profile or pump")
        if type(h["enabled"]) is not bool or type(h.get("occupancy_approved",False)) is not bool:raise ValueError("Invalid head options")
        for f in ("temperature_entity","humidity_entity"):assert_entity(h.get(f),"sensor")
        h.setdefault("legacy_aliases",False)
        if type(h["legacy_aliases"]) is not bool:raise ValueError("Invalid legacy alias option")
        if h["legacy_aliases"] and not any(h.get(k+"_entity") for k in ("temperature","humidity")):
            raise ValueError(f"{h['name']}: save at least one physical sensor mapping before enabling legacy aliases")
        h.setdefault("sensor_push_enabled",False)
        if type(h["sensor_push_enabled"]) is not bool:raise ValueError("Invalid sensor push option")
        for kind in ("temperature","humidity"):
            k=kind+"_push_action";h.setdefault(k,"auto" if not h["sensor_push_enabled"] else "");action=h[k]
            if not isinstance(action,str) or (action and action!="auto" and not re.fullmatch(r"esphome\.[a-z0-9_]+_report_"+kind,action)):
                raise ValueError("Use an ESPHome report_"+kind+" action")
            if action and action!="auto" and action in used_actions:raise ValueError("ESPHome report action assigned to more than one head")
            if action and action!="auto":used_actions.add(action)
        if h["sensor_push_enabled"] and not h["temperature_push_action"] and not h["humidity_push_action"]:
            raise ValueError("Select at least one ESPHome report action before enabling sensor delivery")
        for f in ("internal_entity","standby_entity","defrost_entity","preheat_entity"):assert_entity(h.get(f),"binary_sensor")
        for f,domain in (("occupancy_entities","binary_sensor"),("cover_entities","cover"),("opening_entities","binary_sensor")):
            for e in h.get(f,[]):assert_entity(e,domain,False)
        validate_settings(h.get("overrides",{}),True)
    aliases={}
    for h in c["heads"]:
        base=h["entity_id"].removeprefix("climate.").removesuffix("_climate")
        for kind in ("temperature","humidity"):
            eid=f"sensor.{base}_remote_{kind}"
            if eid in aliases and (h["legacy_aliases"] or aliases[eid]):raise ValueError("Legacy alias IDs collide")
            aliases[eid]=h["legacy_aliases"]
    if any(h["legacy_aliases"] and h.get(k+"_entity") in aliases for h in c["heads"] for k in ("temperature","humidity")):
        raise ValueError("Select physical sensors, not head-unit aliases")
    assert_entity(c.get("weather_entity"),"weather")
    for f in ("environment_entities","erv_entities"):
        for e in c.get(f,[]):assert_entity(e,optional=False)
    return c
