"""Private SQLite telemetry. All calls run on HA's executor, never the event loop."""
from __future__ import annotations
import csv
from bisect import bisect_right
from math import isfinite
import io
import json
import os
from pathlib import Path
import sqlite3
import time
import zipfile

def _json(x):
    return json.dumps(x, separators=(",",":"), allow_nan=False, default=str)


ACTIVITY_TYPES=("active","idle","off","idle_off","other","mixed","unknown")

def finite(n):
    return isinstance(n,(int,float)) and not isinstance(n,bool) and isfinite(n)

def reported_activity(sample, check_flags=True):
    """Reported head demand, not the actual compressor state."""
    mode=sample.get("mode",sample.get("state"))
    action=sample.get("hvac_action")
    if mode not in ("heat","cool","auto","heat_cool","dry","fan_only","off"):
        return "unknown"
    if check_flags and (sample.get("defrost_entity")=="on" or sample.get("preheat_entity")=="on"):
        return "other"
    if mode=="off":
        return "off" if action in (None,"off","idle") else "unknown"
    if action in ("heating","cooling"):return "active"
    if action=="idle":return "idle"
    if action in ("drying","fan","defrosting","preheating"):return "other"
    return "unknown"

def aggregate_activity(states):
    if not states:return "unknown"
    kinds=set(states)
    if "active" in kinds:return "active"
    if "unknown" in kinds:return "unknown"
    if "other" in kinds:return "other"
    if kinds=={"idle"}:return "idle"
    if kinds=={"off"}:return "off"
    if kinds=={"idle","off"}:return "idle_off"
    return "unknown"

def interval_activity(before_pump,after_pump,before_heads,after_heads,events,start,end):
    """Conservative attribution using both snapshots and observed climate transitions.

    A recorded change of any head's activity makes the interval mixed. Old samples
    have historical membership on each head; new pump samples also list expected heads.
    """
    if before_pump is None or after_pump is None:return "unknown"
    br,bp=before_pump;ar,ap=after_pump
    if br!=ar or not before_heads or set(before_heads)!=set(after_heads):return "unknown"
    for pump,heads in ((bp,before_heads),(ap,after_heads)):
        if "head_ids" in pump and set(pump["head_ids"])!=set(heads):return "unknown"
    if bp.get("energy_entity") and ap.get("energy_entity") and bp["energy_entity"]!=ap["energy_entity"]:return "unknown"
    result=[]
    for ident,(rev,b) in before_heads.items():
        rev2,a=after_heads[ident]
        if rev!=br or rev2!=ar or not b.get("entity_id") or b.get("entity_id")!=a.get("entity_id"):return "unknown"
        kind=reported_activity(b);after=reported_activity(a)
        if kind!=after:return "mixed"
        base=reported_activity(b,False)
        times,changes=events.get(b["entity_id"],([],[]))
        lo=bisect_right(times,start);hi=bisect_right(times,end)
        if any(reported_activity(v,False)!=base for v in changes[lo:hi]):return "mixed"
        result.append(kind)
    return aggregate_activity(result)

def _activity_summary():
    return {k:{"energy_kwh":None,"intervals":0,"seconds":0,"avg_power_w":None} for k in ACTIVITY_TYPES}

class Telemetry:
    def __init__(self,path):
        self.path=Path(path)

    def connect(self):
        self.path.parent.mkdir(parents=True,exist_ok=True)
        db=sqlite3.connect(self.path,timeout=10)
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA synchronous=NORMAL")
        db.executescript("""
        CREATE TABLE IF NOT EXISTS samples (
          ts INTEGER NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL,
          revision INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(ts,kind,id));
        CREATE INDEX IF NOT EXISTS samples_entity_ts ON samples(kind,id,ts);
        CREATE TABLE IF NOT EXISTS transitions (
          ts REAL NOT NULL, head TEXT NOT NULL, data TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS transitions_ts ON transitions(ts);
        CREATE TABLE IF NOT EXISTS decisions (
          ts REAL NOT NULL, head TEXT NOT NULL, data TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS decisions_ts ON decisions(ts);
        CREATE TABLE IF NOT EXISTS hourly (
          ts INTEGER NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
          PRIMARY KEY(ts,kind,id));
        CREATE TABLE IF NOT EXISTS daily (
          ts INTEGER NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
          PRIMARY KEY(ts,kind,id));
        """)
        return db

    def size(self):
        return sum(Path(str(self.path)+suffix).stat().st_size for suffix in ("","-wal","-shm") if Path(str(self.path)+suffix).exists())

    def append(self,ts,revision,samples,events,decisions,settings):
        # Refuse growth at soft cap, no hardware action. Purging still permitted.
        now=time.time()
        db=self.connect()
        try:
            with db:
                db.execute("DELETE FROM samples WHERE ts<?",(now-settings["retention_5m_days"]*86400,))
                for table in ("transitions","decisions"):
                    db.execute(f"DELETE FROM {table} WHERE ts<?",(now-settings["retention_events_days"]*86400,))
                db.execute("DELETE FROM hourly WHERE ts<?",(now-settings["retention_hourly_days"]*86400,))
                if self.size()>=settings["storage_limit_mb"]*1000000:
                    return {"error":"Storage budget reached; telemetry suspended","bytes":self.size()}
                for kind,ident,value in samples:
                    # Exactly one row per bucket; missing interval is not zero.
                    old=db.execute("SELECT ts,data,revision FROM samples WHERE kind=? AND id=? AND ts<? ORDER BY ts DESC LIMIT 1",(kind,ident,ts)).fetchone()
                    if kind=="pump":
                        e=value.get("energy_kwh"); previous=json.loads(old[1]) if old else {};prior=previous.get("energy_kwh")
                        # Never subtract cumulative readings from different physical meters.
                        old_meter=previous.get("energy_entity");new_meter=value.get("energy_entity")
                        same_meter=old and (old_meter==new_meter if old_meter and new_meter else old[2]==revision)
                        if same_meter and ts-old[0]==300 and finite(e) and finite(prior) and e>=prior:
                            value["interval_kwh"]=round(e-prior,6);value["energy_quality"]="counter_delta"
                        else:
                            value["interval_kwh"]=None;value["energy_quality"]="gap_or_reset"
                    changed=db.execute("INSERT OR IGNORE INTO samples VALUES(?,?,?,?,?)",(ts,kind,ident,revision,_json(value))).rowcount
                    if changed:
                        for table,period in (("hourly",3600),("daily",86400)):
                            bt=ts//period*period
                            row=db.execute(f"SELECT data FROM {table} WHERE ts=? AND kind=? AND id=?",(bt,kind,ident)).fetchone()
                            agg=json.loads(row[0]) if row else {"sample_count":0,"metrics":{}}
                            agg["sample_count"]+=1
                            for k,v in value.items():
                                if isinstance(v,(int,float)) and not isinstance(v,bool) and k in ("temperature_f","room_f","humidity","power_w","interval_kwh","outdoor_f","desired_f","setpoint_f"):
                                    m=agg["metrics"].setdefault(k,{"count":0,"sum":0.0,"min":v,"max":v})
                                    m["count"]+=1;m["sum"]+=v;m["min"]=min(m["min"],v);m["max"]=max(m["max"],v)
                            db.execute(f"INSERT OR REPLACE INTO {table} VALUES(?,?,?,?)",(bt,kind,ident,_json(agg)))
                db.executemany("INSERT INTO transitions VALUES(?,?,?)",[(t,h,_json(v)) for t,h,v in events])
                db.executemany("INSERT INTO decisions VALUES(?,?,?)",[(t,h,_json(v)) for t,h,v in decisions])
            return {"bytes":self.size(),"error":None}
        finally: db.close()

    def energy_overview(self, pump_ids, start, now, include_activity=True):
        """Actual counter deltas, optionally classified by reported head activity."""
        ids=set(pump_ids)
        if not ids:return {"points":[],"energy_kwh":None,"known_intervals":0,"expected_intervals":0,"per_pump":{}}
        db=self.connect()
        try:
            first=int(start)//300*300;last=int(now)//300*300
            expected=max(0,(last-first)//300)
            per_pump={ident:{"energy_kwh":None,"known_intervals":0,"expected_intervals":expected,
                "activity":_activity_summary(),"idle_points":[],"idle_percent":None} for ident in ids}
            pumps={};heads={};event_index={}
            for ts,ident,rev,raw in db.execute("SELECT ts,id,revision,data FROM samples WHERE kind='pump' AND ts>=? AND ts<=? ORDER BY ts",(first,last)):
                if ident in ids:pumps.setdefault(ts,{})[ident]=(rev,json.loads(raw))
            if include_activity:
                for ts,ident,rev,raw in db.execute("SELECT ts,id,revision,data FROM samples WHERE kind='head' AND ts>=? AND ts<=?",(first,last)):
                    x=json.loads(raw);pid=x.get("pump")
                    if pid in ids:heads.setdefault((ts,pid),{})[ident]=(rev,x)
                for ts,ident,raw in db.execute("SELECT ts,head,data FROM transitions WHERE ts>? AND ts<? AND head LIKE 'climate.%' ORDER BY ts",(first,last+300)):
                    times,changes=event_index.setdefault(ident,([],[]))
                    times.append(ts);changes.append(json.loads(raw))
            points=[]
            for ts in range(first,last+1,300):
                bucket=pumps.get(ts,{})
                values=[v[1].get("power_w") for v in bucket.values()]
                valid=[v for v in values if finite(v)]
                points.append({"ts":ts,"power_w":sum(valid) if len(valid)==len(ids) else None,"reporting":len(valid)})
                if ts<=start:continue
                for ident,entry in bucket.items():
                    rev,x=entry;delta=x.get("interval_kwh")
                    if not finite(delta) or delta<0:continue
                    meter=per_pump[ident];meter["known_intervals"]+=1
                    meter["energy_kwh"]=(meter["energy_kwh"] or 0.0)+delta
                    if not include_activity:continue
                    prev=pumps.get(ts-300,{}).get(ident)
                    prior=prev[1] if prev else {}
                    end_time=x.get("sampled_at",ts);start_time=prior.get("sampled_at",ts-300)
                    duration=end_time-start_time if finite(end_time) and finite(start_time) else 0
                    timing_ok=60<=duration<=540 and ts-300<=start_time<ts and ts<=end_time<ts+300
                    kind=interval_activity(prev,entry,heads.get((ts-300,ident),{}),heads.get((ts,ident),{}),
                                           event_index,start_time,end_time) if timing_ok else "unknown"
                    item=meter["activity"][kind];item["energy_kwh"]=(item["energy_kwh"] or 0.0)+delta
                    item["intervals"]+=1
                    # Actual elapsed meter sample duration, or nominal bucket duration
                    # for older rows with no sample timestamp. Invalid timing is unknown.
                    item["seconds"]+=duration if timing_ok else 300
                    if kind in ("idle","off","idle_off"):
                        t0=prior.get("outdoor_f");t1=x.get("outdoor_f")
                        if finite(t0) and finite(t1):
                            meter["idle_points"].append({"ts":ts,"outdoor_f":round((t0+t1)/2,2),
                                "power_w":round(delta*3600000/duration,1),"activity":kind})
            known=sum(meter["known_intervals"] for meter in per_pump.values())
            energy=sum(meter["energy_kwh"] or 0.0 for meter in per_pump.values())
            for meter in per_pump.values():
                total=meter["energy_kwh"];idle=meter["activity"]["idle"]["energy_kwh"]
                meter["idle_percent"]=round(100*idle/total,2) if total and idle is not None else None
                # No idle intervals is not a proven zero share if coverage is unknown.
                if total and idle is None and meter["activity"]["unknown"]["intervals"]==0 and meter["activity"]["mixed"]["intervals"]==0 and meter["known_intervals"]==expected:
                    meter["idle_percent"]=0.0
                if total is not None:meter["energy_kwh"]=round(total,6)
                for item in meter["activity"].values():
                    if item["energy_kwh"] is not None:
                        item["avg_power_w"]=round(item["energy_kwh"]*3600000/item["seconds"],1)
                        item["energy_kwh"]=round(item["energy_kwh"],6)
            return {"points":points,"energy_kwh":round(energy,6) if known else None,"known_intervals":known,
                    "expected_intervals":expected*len(ids),"per_pump":per_pump}
        finally: db.close()

    def pump_detail(self,pump_id,start,end,reference_f=4):
        from .analytics import pump_detail
        db=self.connect()
        try:return pump_detail(db,pump_id,start,end,reference_f)
        finally:db.close()

    def history(self,days=1,limit=200):
        db=self.connect()
        try:
            return [{"ts":t,"head":h,**json.loads(v)} for t,h,v in db.execute("SELECT ts,head,data FROM decisions WHERE ts>=? ORDER BY ts DESC LIMIT ?",(time.time()-days*86400,limit))]
        finally: db.close()

    def export(self,days,config,versions,tz,include_occupancy=True):
        cutoff=time.time()-days*86400
        db=self.connect()
        target=io.BytesIO()
        def scrub(v):
            if include_occupancy:return v
            if isinstance(v,dict):
                return {k:scrub(x) for k,x in v.items() if "occup" not in k.lower() and "presence" not in k.lower()}
            if isinstance(v,list):return [scrub(x) for x in v]
            return v
        try:
            with zipfile.ZipFile(target,"w",zipfile.ZIP_DEFLATED,compresslevel=6) as z:
                z.writestr("manifest.json",json.dumps({"schema":1,"generated_utc":time.time(),"timezone":tz,"days":days,
                    "temperature_unit":"F","energy_unit":"kWh","power_unit":"W","sample_seconds":300,
                    "notes":"Snapshots, not interval runtime. Energy deltas are estimated from adjacent counter samples. Null is missing. Hourly/daily buckets are UTC.","occupancy_included":include_occupancy},indent=2))
                z.writestr("configuration.json",json.dumps(scrub(config),indent=2))
                z.writestr("configuration_history.json",json.dumps(scrub(versions),indent=2))
                for table,fields in (("samples","ts,kind,id,revision,data"),("transitions","ts,head,data"),
                    ("decisions","ts,head,data"),("hourly","ts,kind,id,data"),("daily","ts,kind,id,data")):
                    with z.open(table+".csv","w") as raw:
                        wrapper=io.TextIOWrapper(raw,encoding="utf-8",newline="",write_through=True)
                        w=csv.writer(wrapper);w.writerow(fields.split(","))
                        for row in db.execute(f"SELECT {fields} FROM {table} WHERE ts>=? ORDER BY ts",(cutoff,)):
                            # IDs are chosen or validated. Escape formula-like user text; data is JSON.
                            decoded=json.loads(row[-1])
                            if not include_occupancy and table=="transitions" and decoded.get("device_class") in ("occupancy","presence","motion"):
                                continue
                            w.writerow(list(row[:-1])+[_json(scrub(decoded))])
                        wrapper.flush();wrapper.detach()
            return target.getvalue()
        finally: db.close()
