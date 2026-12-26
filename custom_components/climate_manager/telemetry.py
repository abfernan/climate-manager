"""Private SQLite telemetry. All calls run on HA's executor, never the event loop."""
from __future__ import annotations
import csv
import io
import json
import os
from pathlib import Path
import sqlite3
import time
import zipfile

def _json(x):
    return json.dumps(x, separators=(",",":"), allow_nan=False, default=str)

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
                    old=db.execute("SELECT ts,data FROM samples WHERE kind=? AND id=? AND ts<? ORDER BY ts DESC LIMIT 1",(kind,ident,ts)).fetchone()
                    if kind=="pump":
                        e=value.get("energy_kwh"); prior=json.loads(old[1]).get("energy_kwh") if old else None
                        if old and ts-old[0]==300 and e is not None and prior is not None and e>=prior:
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

    def energy_overview(self, pump_ids, start, now):
        """Actual five-minute samples; no interpolation, missing values stay null."""
        if not pump_ids:return {"points":[],"energy_kwh":None,"known_intervals":0,"expected_intervals":0}
        db=self.connect()
        try:
            ids=set(pump_ids);buckets={};energy=0.0;known=0
            first=int(start)//300*300;last=int(now)//300*300
            for ts,ident,raw in db.execute("SELECT ts,id,data FROM samples WHERE kind='pump' AND ts>=? AND ts<=? ORDER BY ts",(first,last)):
                if ident not in ids:continue
                x=json.loads(raw);b=buckets.setdefault(ts,{})
                b[ident]=x.get("power_w")
                # Counter delta ending at midnight belongs to the preceding day.
                delta=x.get("interval_kwh")
                if ts>start and isinstance(delta,(int,float)) and delta>=0:
                    known+=1;energy+=delta
            points=[]
            for ts in range(first,last+1,300):
                readings=buckets.get(ts,{})
                values=[readings.get(i) for i in ids]
                valid=[v for v in values if isinstance(v,(int,float))]
                points.append({"ts":ts,"power_w":sum(valid) if len(valid)==len(ids) else None,"reporting":len(valid)})
            return {"points":points,"energy_kwh":round(energy,3) if known else None,"known_intervals":known,
                    "expected_intervals":max(0,(last-first)//300)*len(ids)}
        finally: db.close()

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
