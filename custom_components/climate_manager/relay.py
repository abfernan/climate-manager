"""Opt-in numeric ESPHome delivery. No timestamps are transmitted to ESPHome."""
from __future__ import annotations
import asyncio
import logging
import re
import time
from .policy import effective_settings

_LOGGER=logging.getLogger(__name__)
KINDS=("temperature","humidity")
FIELDS={"temperature":"current_temperature_C","humidity":"current_humidity_pct"}

def action_valid(action,kind):
    return isinstance(action,str) and re.fullmatch(r"esphome\.[a-z0-9_]+_report_"+kind,action) is not None

def delivery_plan(config,head,kind,measurement,available,resolution=None):
    """Pure gating: HA-only timestamps are not verified physical measurements."""
    pref=effective_settings(config,head)
    action,owned,problem=resolution if resolution is not None else (head.get(kind+"_push_action") or "",True,None)
    limit=min(pref["sensor_push_freshness_minutes"],measurement.get("freshness_limit_minutes",pref["sensor_push_freshness_minutes"]))
    out={"action":action,"limit_minutes":limit,"interval_seconds":pref["sensor_push_interval_seconds"],
         "status":"disabled","value":None,"token":None}
    if not config["settings"]["sensor_push_master"] or not head.get("sensor_push_enabled"):return out
    if config["operating_mode"]=="paused":return {**out,"status":"paused"}
    if problem:return {**out,"status":problem}
    if not owned:return {**out,"status":"action_wrong_device"}
    if not action_valid(action,kind):return {**out,"status":"action_not_configured"}
    if not available:return {**out,"status":"action_unavailable"}
    if measurement.get("basis")!="zigbee_report":return {**out,"status":"unverified_source"}
    age=measurement.get("age_minutes")
    if age is None:return {**out,"status":"awaiting_report"}
    if age>=limit or measurement.get("status")=="stale":return {**out,"status":"stale"}
    token=measurement.get("payload")
    if measurement.get("status")!="fresh" or not token or token=="invalid":return {**out,"status":"measurement_unavailable"}
    value=measurement.get("value")
    if value is None:return {**out,"status":"measurement_unavailable"}
    value=round((value-32)*5/9,2) if kind=="temperature" else round(value,2)
    return {**out,"status":"ready","value":value,"token":token,"source":measurement.get("monitor_entity")}

def due(plan,last,now,on_report=True):
    if plan["status"]!="ready":return False
    if last.get("attempt") is not None and now-last["attempt"]<15 and last.get("failed"):return False
    if last.get("success") is None:return True
    if on_report and plan["token"]!=last.get("token"):return True
    return now-last["success"]>=plan["interval_seconds"]

class SensorRelay:
    def __init__(self,controller):
        self.c=controller
        self.records={}
        self.tasks={}
        self.closed=False
        self.slots=asyncio.Semaphore(4)

    def plan(self,h,kind,now):
        pref=effective_settings(self.c.config,h)
        m=self.c.measurement(h,kind,pref,now)
        resolution=self.c.resolve_push(h,kind)
        action=resolution[0]
        available=action_valid(action,kind) and self.c.hass.services.has_service(*action.split(".",1))
        return delivery_plan(self.c.config,h,kind,m,available,resolution)

    def record(self,h,kind,plan):
        key=(h["id"],kind)
        identity=(h["entity_id"],plan["action"],plan.get("source"))
        old=self.records.get(key)
        # Preserve last successful call when the same source goes unavailable.
        if old and old["identity"][:2]==identity[:2] and (identity[2] is None or old["identity"][2]==identity[2]):return old
        new={"identity":identity,"attempt":None,"success":None,"token":None,"value":None,"failed":False,"error":None}
        self.records[key]=new
        return new

    def overview(self,h,kind,now=None):
        now=time.time() if now is None else now
        p=self.plan(h,kind,now)
        record=self.records.get((h["id"],kind),{})
        identity=record.get("identity")
        if identity and (identity[:2]!=(h["entity_id"],p["action"]) or (p.get("source") and identity[2]!=p["source"])):record={}
        status=p["status"]
        if status=="ready":
            status="sending" if (h["id"],kind) in self.tasks else "error" if record.get("failed") else "delivering" if record.get("success") is not None else "waiting_to_send"
        return {"status":status,"action":p["action"],"freshness_limit_minutes":p["limit_minutes"],
                "interval_seconds":p["interval_seconds"],"last_attempt":record.get("attempt"),
                "last_success":record.get("success"),"last_value":record.get("value"),
                "error":record.get("error"),"unit":"°C" if kind=="temperature" else "%"}

    def kick(self):
        if self.closed or self.c.closed:return
        if not self.c.config["settings"]["sensor_push_master"] or self.c.config["operating_mode"]=="paused":return
        now=time.time()
        for h in self.c.config["heads"]:
            if not h.get("sensor_push_enabled"):continue
            for kind in KINDS:
                key=(h["id"],kind)
                if key in self.tasks:continue
                p=self.plan(h,kind,now)
                if p["status"]!="ready":continue
                record=self.record(h,kind,p)
                if not due(p,record,now,effective_settings(self.c.config,h)["sensor_push_on_report"]):continue
                task=self.c.hass.async_create_task(self.send(key))
                self.tasks[key]=task
                task.add_done_callback(lambda t,k=key:self.done(k,t))

    def done(self,key,task):
        if self.tasks.get(key) is task:self.tasks.pop(key,None)
        if not task.cancelled():
            try:task.result()
            except Exception:_LOGGER.exception("Sensor delivery task failed")

    async def send(self,key):
        async with self.slots:
            if self.closed or self.c.closed:return
            h=self.c.find_head(key[0]);kind=key[1]
            if not h:return
            now=time.time();p=self.plan(h,kind,now)
            if p["status"]!="ready":return
            rec=self.record(h,kind,p)
            if not due(p,rec,now,effective_settings(self.c.config,h)["sensor_push_on_report"]):return
            # Re-read and validate just before the actual call; never queue old values.
            rec["attempt"]=now
            try:
                domain,service=p["action"].split(".",1)
                await asyncio.wait_for(self.c.hass.services.async_call(domain,service,{FIELDS[kind]:p["value"]},blocking=True),timeout=10)
            except asyncio.CancelledError:raise
            except Exception as exc:
                rec.update(failed=True,error=f"{type(exc).__name__}: {exc}"[:240])
            else:
                rec.update(success=time.time(),token=p["token"],value=p["value"],failed=False,error=None)

    async def stop(self):
        self.closed=True
        tasks=list(self.tasks.values())
        for t in tasks:t.cancel()
        if tasks:await asyncio.gather(*tasks,return_exceptions=True)
        self.tasks.clear()
