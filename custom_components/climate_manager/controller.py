"""Home Assistant adapter for the pure policy engine."""
from __future__ import annotations
import asyncio
import logging
import time
from copy import deepcopy
from datetime import datetime, timezone, timedelta
from homeassistant.core import Context, callback
from homeassistant.helpers import device_registry as dr, entity_registry as er, area_registry as ar
from homeassistant.helpers.storage import Store
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.const import EVENT_STATE_CHANGED
from homeassistant.util import dt as dt_util
from .const import DOMAIN, SCHEMA, VERSION
from .policy import (default_config, validate_config, resolve, ramp_plan, equipment_target, effective_settings,
                     number, to_f, from_f, by_id, next_boundary, assert_temp, command_confirmed)
from .commands import attempted, failed, observe, eligible_at, safe_to_detect_override, BUSY
from .telemetry import Telemetry
from .freshness import monitor_index, measure, activity, diagnosis, MONITOR
from .sensor_history import SensorHistory
from .relay import SensorRelay
from .esphome_links import resolve_node, action_for, select_candidates, action_resolution
from .legacy_mapping import alias_id, existing_source, migration_preview
from .equipment import members, effective_area, effective_floor, room_candidates, outdoor_candidates, select_outdoor

_LOGGER=logging.getLogger(__name__)

class Controller:
    def __init__(self,hass):
        self.hass=hass
        self.store=Store(hass,SCHEMA,DOMAIN+".state")
        self.config=default_config()
        self.runtime={"specials":{},"overrides":{},"ramps":{},"homecoming":None,"commands":{},"special_history":{}}
        self.versions=[]
        self.status={}
        self.next_dispatch=None
        self.observed={}
        self.last_command={}
        self.occupied_last={}
        self.owned_contexts=set()
        self.dirty=False
        self.lock=asyncio.Lock()
        self.telemetry=Telemetry(hass.config.path(DOMAIN,"telemetry.sqlite3"))
        self.storage_status={}
        self.events=[];self.decisions=[]
        self.tracked=set()
        self.last_bucket=None
        self.last_eval=0
        self.started=time.time()
        self.last_discovery=0
        self.discovery={}
        self._inventory_cache=[];self._inventory_stamp=0
        self._inventory_lookup={}
        self.save_duration_ms=None
        self.unsub=[]
        self.closed=False
        self.monitor_index={}
        self.monitor_entities=set()
        self.payload_sync=None
        self.sensor_history=SensorHistory(time.time())
        self.relay=SensorRelay(self)

    async def start(self):
        data=await self.store.async_load()
        if data:
            self.config=validate_config(data["config"])
            self.runtime={**self.runtime,**data.get("runtime",{})}
            self.versions=data.get("versions",[])
        else:
            await self.save()
        self.last_command={i:r["sent_at"] for i,r in self.runtime["commands"].items() if number(r.get("sent_at")) is not None}
        self.refresh_discovery()
        self.refresh_monitors()
        self.unsub.append(async_track_time_interval(self.hass,self._timer,timedelta(seconds=1)))
        self.unsub.append(async_track_time_interval(self.hass,self._relay_timer,timedelta(seconds=5)))
        self.unsub.append(self.hass.bus.async_listen(EVENT_STATE_CHANGED,self.on_state_change))
        self.unsub.append(self.hass.bus.async_listen("zigbee_sensor_monitor_report",self.on_sensor_report))
        self.hass.async_create_task(self.tick())
        self.relay.kick()

    async def stop(self):
        self.closed=True
        for unsub in self.unsub:unsub()
        self.unsub.clear()
        await self.relay.stop()
        async with self.lock:
            await self.save()

    async def save(self):
        await self.store.async_save({"config":self.config,"runtime":self.runtime,"versions":self.versions[-30:]})
        self.dirty=False

    async def change_config(self,new,revision):
        requested=time.monotonic()
        async with self.lock:
            if revision!=self.config["revision"]:raise ValueError("Configuration changed elsewhere. Reload before saving.")
            new=deepcopy(new);validate_config(new)
            if new["settings"]["adaptive_recovery_enabled"] or new["settings"]["demand_management_enabled"]:
                raise ValueError("Adaptive recovery and demand management are not implemented in this release")
            old=self.config
            # Existing explicit assignments remain visible after upgrades, but
            # a new explicit action must be verified against the head's node.
            for h in new["heads"]:
                before=next((x for x in old["heads"] if x["entity_id"]==h["entity_id"]),{})
                for kind in ("temperature","humidity"):
                    key=kind+"_push_action";value=h[key]
                    if value not in ("","auto") and value!=before.get(key):
                        expected=self.esphome_links(h)["expected"][kind]
                        if not expected or value!=expected:
                            raise ValueError(f"{h['name']}: action does not belong to the verified ESPHome node; use Auto-discover")
            new["revision"]=old["revision"]+1
            versions=(self.versions+[{"saved_at":time.time(),"config":deepcopy(old)}])[-30:]
            ids={h["id"] for h in new["heads"]}
            runtime=deepcopy(self.runtime)
            runtime["overrides"]={i:v for i,v in runtime["overrides"].items() if i in ids}
            # Preserve unaffected recovery clocks and command acknowledgement history.
            matched={h["id"] for h in new["heads"] if any(x["id"]==h["id"] and x["entity_id"]==h["entity_id"] for x in old["heads"])}
            runtime["ramps"]={i:v for i,v in runtime["ramps"].items() if i in matched}
            for i,r in runtime["ramps"].items():
                old_h=by_id(old["heads"],i);new_h=by_id(new["heads"],i)
                before=effective_settings(old,old_h)["ramp_interval_minutes"]*60;after=effective_settings(new,new_h)["ramp_interval_minutes"]*60
                if "last_step_at" not in r:r["last_step_at"]=r.get("next_at",time.time())-before
                r["next_at"]=r["last_step_at"]+after
            runtime["commands"]={i:v for i,v in runtime.get("commands",{}).items() if i in matched}
            runtime["special_history"]={i:v for i,v in runtime.get("special_history",{}).items() if by_id(new["specials"],i)}
            runtime["specials"]={i:v for i,v in runtime["specials"].items() if by_id(new["specials"],i)}
            # Persist the complete transaction once, before changing live state.
            await self.store.async_save({"config":new,"runtime":runtime,"versions":versions})
            self.config=new;self.versions=versions;self.runtime=runtime;self.dirty=False
            self.started=time.time()
            self.observed.clear();self.next_dispatch=None
            self.last_command={i:v for i,v in self.last_command.items() if i in matched}
            self.refresh_discovery()
            self.refresh_monitors()
            if self.payload_sync:self.payload_sync()
            self.relay.kick()
            self.save_duration_ms=round((time.monotonic()-requested)*1000)
            return self.config

    def find_head(self,ident):
        return next((h for h in self.config["heads"] if ident in (h["id"],h["entity_id"])),None)

    def state(self,e):return self.hass.states.get(e) if e else None
    def val(self,e):
        s=self.state(e)
        return s.state if s and s.state not in ("unknown","unavailable") else None
    def system_unit(self):return str(self.hass.config.units.temperature_unit)
    def home_state(self):
        e=self.config["home_state_entity"]
        if not e:return self.runtime.get("local_home_state",self.config["home_state"])
        v=self.val(e)
        return next((k for k,strval in self.config["home_options"].items() if strval==v),None)

    def actual_sensor(self,h,key):
        """Explicit sensors or source of existing mapped alias, never use alias heartbeat as freshness."""
        if h.get(key):return h[key]
        kind="temperature" if key=="temperature_entity" else "humidity"
        return existing_source(self.state,alias_id(h,kind))

    def esphome_links(self,h,include_selector=False):
        reg=er.async_get(self.hass)
        e=reg.async_get(h["entity_id"])
        entry=self.hass.config_entries.async_get_entry(e.config_entry_id) if e and e.config_entry_id else None
        node=resolve_node(e,entry)
        # ESPHome service addresses are node-wide: two configured heads sharing
        # one node are ambiguous and must not both receive the same report.
        shared=False
        if node:
            for other in self.config["heads"]:
                if other["entity_id"]==h["entity_id"]:continue
                oe=reg.async_get(other["entity_id"])
                if not oe:continue
                other_entry=self.hass.config_entries.async_get_entry(oe.config_entry_id) if oe.config_entry_id else None
                if oe.config_entry_id==e.config_entry_id or resolve_node(oe,other_entry)==node:
                    shared=True;break
        expected={k:action_for(node,k) for k in ("temperature","humidity")}
        available={k:bool(v and self.hass.services.has_service(*v.split(".",1))) for k,v in expected.items()}
        result={"node":node,"expected":expected,"available":available,"shared_node":shared}
        if include_selector:
            choices=select_candidates(e,reg.entities.values(),self.state) if node and not shared else []
            result["selector"]=choices[0] if len(choices)==1 else None
            result["selector_ambiguous"]=len(choices)>1
            internal=self.state(h.get("internal_entity"))
            result["internal"]=internal.state if internal else None
        return result

    def resolve_push(self,h,kind):
        return action_resolution(h,kind,self.esphome_links(h))

    def migration_preview(self):
        return migration_preview(self.config["heads"],er.async_get(self.hass),self.state,DOMAIN)

    async def select_temperature_source(self,head_id,option):
        h=self.find_head(head_id)
        if not h:raise ValueError("Unknown head")
        link=self.esphome_links(h,True);selector=link.get("selector")
        if not selector or selector["selected"] in (None,"unknown","unavailable") or option not in selector["options"]:
            raise ValueError("Temperature source is not available for the associated device")
        if not self.hass.services.has_service("select","select_option"):
            raise ValueError("Select action unavailable")
        await self.hass.services.async_call("select","select_option",
            {"entity_id":selector["entity_id"],"option":option},blocking=True)

    def refresh_monitors(self):
        self.monitor_index=monitor_index(er.async_get(self.hass).entities.values(),self.state)
        self.monitor_entities={m["monitor"] for matches in self.monitor_index.values() for m in matches}
        entries=self.hass.config_entries.async_entries(MONITOR)
        if entries:
            values={**entries[0].data,**entries[0].options}
            for r in self.sensor_channels():r["monitor_limit_minutes"]=values.get("stale_minutes",90)

    @callback
    def on_sensor_report(self,event):
        if self.config["settings"]["telemetry_enabled"]:
            self.sensor_history.report(event.data,time.time())
        self.relay.kick()

    @callback
    def _relay_timer(self,_now):
        self.relay.kick()

    def sensor_channels(self):
        # One row per real measurement endpoint, even if no climate head uses it.
        return {r["monitor"]:r for rows in self.monitor_index.values() for r in rows}.values()

    def sample_sensor_health(self,now):
        if not self.config["settings"]["telemetry_enabled"]:return
        settings=self.config["settings"]
        for r in self.sensor_channels():
            limit=settings["stale_minutes" if r["kind"]=="temperature" else "humidity_stale_minutes"]
            m=measure(r["monitor"],r["kind"],self.state,self.monitor_index,now,limit)
            self.sensor_history.sample(r["channel_key"],now,m["status"]=="fresh")

    def sensor_overview(self):
        from .sensor import payload_unique_id
        now=time.time();self.refresh_monitors()
        settings=self.config["settings"];reg=er.async_get(self.hass);devices=dr.async_get(self.hass)
        out={};used=set()
        def metadata(source,monitor):
            e=reg.async_get(source) if source else None
            me=reg.async_get(monitor) if monitor else None
            dev=devices.async_get(e.device_id) if e and e.device_id else None
            if dev is None and me and me.device_id:
                md=devices.async_get(me.device_id)
                if md and md.via_device_id:dev=devices.async_get(md.via_device_id)
                dev=dev or md
            s=self.state(source)
            name=(dev.name_by_user or dev.name) if dev else (s.name if s else source or monitor)
            meta={"device_id":dev.id if dev else None,"name":name,"model":dev.model if dev else None,
                  "firmware":dev.sw_version if dev else None,"battery":None,"rssi":None,"lqi":None}
            if dev:
                for ent in er.async_entries_for_device(reg,dev.id):
                    ss=self.state(ent.entity_id)
                    if not ss:continue
                    key=ent.entity_id.lower()
                    if ss.attributes.get("device_class")=="battery":meta["battery"]=number(ss.state)
                    if ent.platform=="zha":
                        if key.endswith("_rssi"):meta["rssi"]=number(ss.state)
                        if key.endswith("_lqi"):meta["lqi"]=number(ss.state)
                    for field in ("rssi","lqi"):
                        if meta[field] is None and ent.platform=="zha":meta[field]=number(ss.attributes.get(field))
            return meta
        def add(source,kind,m,r=None):
            meta=metadata(source,m.get("monitor_entity"))
            key=(r["channel_key"][0] if r else meta["device_id"] or source)
            if key not in out:out[key]={**meta,"id":key,"measurements":[]}
            a=activity(m["activity_entity"],self.state,now,settings["activity_stale_minutes"])
            stats=self.sensor_history.summary(r["channel_key"],now,settings["report_gap_warning_minutes"]) if r else None
            m["overdue"]=m["basis"]=="zigbee_report" and m["age_minutes"] is not None and m["age_minutes"]>settings["report_gap_warning_minutes"]
            row={**m,"kind":kind,"activity":a,"statistics":stats,"heads":[],"endpoint":r["channel_key"][1] if r else None}
            for h in self.config["heads"]:
                pref=effective_settings(self.config,h);actual=self.measurement(h,kind,pref,now)
                match=actual["monitor_entity"]==m["monitor_entity"] if m["monitor_entity"] else actual["source_entity"]==source
                if match and (m["monitor_entity"] or source):
                    eid=reg.async_get_entity_id("sensor",DOMAIN,payload_unique_id(h["entity_id"],kind))
                    state=self.state(eid)
                    row["heads"].append({"name":h["name"],"entity_id":h["entity_id"],"payload_entity":eid,
                                         "payload_status":"valid" if state and state.state not in ("invalid","unknown","unavailable") else "invalid" if state else "unavailable",
                                         "freshness_limit_minutes":actual["freshness_limit_minutes"],"measurement_status":actual["status"],
                                         "delivery":self.relay.overview(h,kind,now)})
            out[key]["measurements"].append(row)
            used.add((source,kind))
        for r in self.sensor_channels():
            kind=r["kind"];limit=settings["stale_minutes" if kind=="temperature" else "humidity_stale_minutes"]
            add(r["source"],kind,measure(r["monitor"],kind,self.state,self.monitor_index,now,limit),r)
        for h in self.config["heads"]:
            for kind in ("temperature","humidity"):
                source=self.actual_sensor(h,kind+"_entity")
                if not source or (source,kind) in used:continue
                m=self.measurement(h,kind,settings,now)
                if m["monitor_entity"]:continue
                add(source,kind,m)
        monitor_options={}
        entries=self.hass.config_entries.async_entries(MONITOR)
        if entries:
            values={**entries[0].data,**entries[0].options}
            monitor_options={"freshness_minutes":values.get("stale_minutes",90),"refresh_seconds":values.get("sample_seconds",30)}
        return {"devices":sorted(out.values(),key=lambda r:str(r["name"]).lower()),"monitor_options":monitor_options,
                "since":self.sensor_history.started,"now":now,"warning_minutes":settings["report_gap_warning_minutes"],
                "telemetry_enabled":settings["telemetry_enabled"]}

    def measurement(self,h,kind,settings,now=None):
        m=measure(self.actual_sensor(h,kind+"_entity"),kind,self.state,self.monitor_index,
                       time.time() if now is None else now,
                       settings["stale_minutes" if kind=="temperature" else "humidity_stale_minutes"])
        m["overdue"]=m["basis"]=="zigbee_report" and m["age_minutes"] is not None and m["age_minutes"]>settings["report_gap_warning_minutes"]
        return m

    def sensor_diagnostics(self,h,settings,now=None):
        now=time.time() if now is None else now
        t=self.measurement(h,"temperature",settings,now)
        u=self.measurement(h,"humidity",settings,now)
        ta=activity(t["activity_entity"],self.state,now,settings["activity_stale_minutes"])
        ha=activity(u["activity_entity"],self.state,now,settings["activity_stale_minutes"])
        return {"temperature":t,"humidity":u,"temperature_activity":ta,"humidity_activity":ha,
                "diagnosis":diagnosis(t,u,ta,ha)}

    def read_room(self,h,settings,measurement=None):
        m=measurement if measurement is not None else self.measurement(h,"temperature",settings)
        f,age=m["value"],m["age_minutes"]
        if f is not None:return f,"physical",age
        internal=h.get("internal_entity")
        if settings["ramp_allow_internal"] and self.val(internal)=="on":
            s=self.state(h["entity_id"])
            if s and s.state not in ("unknown","unavailable"):
                stamp=getattr(s,"last_reported",None) or s.last_updated
                n=to_f(s.attributes.get("current_temperature"),self.system_unit())
                a=max(0,time.time()-stamp.timestamp())/60
                if n is not None and 20<=n<=120 and a<=settings["stale_minutes"]:
                    return n,"internal",a
        return None,"unavailable",age

    def inventory(self,force=False):
        # Registry metadata is not live telemetry. Cache it for frequent status requests.
        now=time.monotonic()
        if not force and self._inventory_stamp and now-self._inventory_stamp<60:
            return self._inventory_cache
        reg=er.async_get(self.hass);devices=dr.async_get(self.hass);areas=ar.async_get(self.hass)
        try:
            from homeassistant.helpers import floor_registry
            floors=floor_registry.async_get(self.hass)
        except (ImportError,AttributeError):
            floors=None
        out=[]
        for s in self.hass.states.async_all():
            e=reg.async_get(s.entity_id)
            dev=devices.async_get(e.device_id) if e and e.device_id else None
            aid=(e.area_id if e else None) or (dev.area_id if dev else None)
            area=areas.async_get_area(aid) if aid else None
            fid=getattr(area,"floor_id",None)
            floor=getattr(floors,"async_get_floor",lambda _:None)(fid) if floors and fid else None
            out.append({"entity_id":s.entity_id,"name":s.name,"domain":s.domain,
                        "area_id":aid,"area":area.name if area else "",
                        "floor_id":fid,"floor_name":getattr(floor,"name",""),"device_id":e.device_id if e else None,
                        "device_class":s.attributes.get("device_class"),"unit":s.attributes.get("unit_of_measurement")})
        self._inventory_cache=out;self._inventory_lookup={e["entity_id"]:e for e in out};self._inventory_stamp=now
        return out

    def head_floor(self,h):
        self.inventory()
        return effective_floor(h,self._inventory_lookup)

    def outdoor(self,p):
        self.inventory()
        stale=self.config["settings"]["stale_minutes"]
        def reader(entity,kind):
            s=self.state(entity)
            if not s or s.state in ("unknown","unavailable"):return None,None
            stamp=getattr(s,"last_reported",None) or s.last_updated
            age=max(0,time.time()-stamp.timestamp())/60
            if kind=="weather":
                f=to_f(s.attributes.get("temperature"),s.attributes.get("temperature_unit"))
            else:
                f=to_f(s.state,s.attributes.get("unit_of_measurement"))
            return (f if f is not None and -70<=f<=150 and age<=stale else None),age
        return select_outdoor(outdoor_candidates(self.config,p,self._inventory_lookup),reader)

    def refresh_discovery(self,force=False):
        inv=self.inventory(force=force);lookup=self._inventory_lookup
        tracked=set();d={}
        # Build area indices once, then resolve only the assigned room.
        by_area={}
        for e in inv:
            if e.get("area_id"):by_area.setdefault(e["area_id"],{})[e["entity_id"]]=e
        for h in self.config["heads"]:
            item=lookup.get(h["entity_id"],{})
            area=effective_area(h,lookup)
            room=by_area.get(area,{})
            area_name=next((e["area"] for e in room.values() if e.get("area")),"")
            found={"area_id":area,"floor_id":item.get("floor_id"),"floor":effective_floor(h,lookup),"area":area_name,
                   **room_candidates(h,{**room,h["entity_id"]:item} if item else room)}
            d[h["id"]]=found
            tracked.add(h["entity_id"])
            for k in ("temperature_entity","humidity_entity","internal_entity","standby_entity","defrost_entity","preheat_entity"):
                e=self.actual_sensor(h,k) if k in ("temperature_entity","humidity_entity") else h.get(k)
                if e:tracked.add(e)
            for k in ("cover_entities","occupancy_entities","opening_entities"):
                tracked.update(h.get(k,[]));tracked.update(found[k])
        for p in self.config["pumps"]:
            tracked.update(p.get(k) for k in ("power_entity","energy_entity","outdoor_entity") if p.get(k))
        tracked.update(self.config.get("environment_entities",[]));tracked.update(self.config.get("erv_entities",[]))
        if self.config.get("weather_entity"):tracked.add(self.config["weather_entity"])
        self.discovery=d;self.tracked=tracked;self.last_discovery=time.time()

    @callback
    def on_state_change(self,event):
        ident=event.data.get("entity_id")
        if self.payload_sync and (ident in self.monitor_entities or ident in self.tracked and ident.startswith("sensor.")):
            self.payload_sync()
        if ident not in self.tracked:return
        old=event.data.get("old_state");new=event.data.get("new_state")
        if old is None or new is None:return
        settings=self.config["settings"]
        if settings["telemetry_enabled"] and len(self.events)<10000:
            domain=new.domain
            # Only state transitions and relevant climate attributes; never raw arbitrary attributes.
            if domain=="climate":
                relevant=lambda s:{k:s.attributes.get(k) for k in ("temperature","hvac_action")}
                if old.state!=new.state or relevant(old)!=relevant(new):
                    self.events.append((event.time_fired.timestamp(),ident,{"state":new.state,**relevant(new)}))
            elif domain in ("binary_sensor","cover") and old.state!=new.state:
                dc=new.attributes.get("device_class")
                if domain=="binary_sensor" and dc in ("motion","presence","occupancy") and not settings["occupancy_telemetry"]:return
                if (domain=="cover" or dc in ("door","window","opening","garage_door")) and not settings["cover_telemetry"]:return
                self.events.append((event.time_fired.timestamp(),ident,{"state":new.state,"device_class":dc,"position":new.attributes.get("current_position")}))
        if new.domain=="climate":
            # Reconcile promptly but bounded by timer; setpoint change detection in tick.
            pass

    def occupancy(self,h,settings,now):
        # Discovered sensors are telemetry-only until explicitly selected and approved.
        selected=h.get("occupancy_entities",[]) if h.get("occupancy_approved") else []
        if not selected:return None
        statuses=[self.val(e) for e in selected]
        if "on" in statuses:
            self.occupied_last[h["id"]]=now;return True
        if any(x!="off" for x in statuses):return None
        last=self.occupied_last.get(h["id"],0)
        return now-last<settings["occupancy_grace_minutes"]*60

    def explicit_override(self,h,temperature,duration=None,next_schedule=None,origin="explicit"):
        assert_temp(temperature)
        s=self.state(h["entity_id"])
        if not s or s.state not in ("heat","cool"):raise ValueError("Head must have Heat or Cool selected")
        prefs=effective_settings(self.config,h);now=dt_util.now();ts=now.timestamp()
        duration=prefs["manual_duration_minutes"] if duration is None else duration
        next_schedule=prefs["manual_next_schedule"] if next_schedule is None else next_schedule
        if not 0<=duration<=10080:raise ValueError("Invalid duration")
        expiry=ts+duration*60 if duration else None
        if next_schedule:
            boundary=next_boundary(self.config,now)
            if boundary:expiry=min(expiry,boundary) if expiry else boundary
        self.runtime["overrides"][h["id"]]={"target_f":temperature,"mode":s.state,"expires":expiry,"created":ts,
            "until_schedule":bool(next_schedule),"origin":origin}
        self.runtime["ramps"].pop(h["id"],None);self.dirty=True

    def expire(self,now,home):
        for ident,s in list(self.runtime["specials"].items()):
            if s.get("end") is not None and s["end"]<=now:
                self.runtime["special_history"][ident]={**s,"status":"expired","ended":now}
                self.runtime["specials"].pop(ident);self.dirty=True
        for ident,o in list(self.runtime["overrides"].items()):
            if (o.get("expires") is not None and o["expires"]<=now) or (home in ("standby","hibernate") and self.config["settings"]["manual_cancel_on_away"]):
                self.runtime["overrides"].pop(ident);self.dirty=True

    async def set_home_state(self,value):
        if value not in ("active","standby","hibernate"):raise ValueError("Invalid Home State")
        if self.config["home_state_entity"]:
            if self.config["operating_mode"]!="managed":raise ValueError("External Home State writes require Managed mode")
            await self.hass.services.async_call("input_select","select_option",{"entity_id":self.config["home_state_entity"],"option":self.config["home_options"][value]},blocking=True)
        else:
            self.runtime["local_home_state"]=value;self.dirty=True

    async def _timer(self,now):
        if not self.closed and (time.time()-self.last_eval>=self.config["settings"]["evaluation_seconds"] or (self.next_dispatch is not None and time.time()>=self.next_dispatch)):
            await self.tick()

    async def tick(self):
        if self.closed or self.lock.locked():return
        async with self.lock:
            try:await self._tick()
            except Exception:
                _LOGGER.exception("Controller evaluation failed; no further commands in this evaluation")

    async def _tick(self):
        now=time.time();self.last_eval=now;cfg=self.config;settings=cfg["settings"];dt=dt_util.now()
        if now-self.last_discovery>=settings["discovery_hours"]*3600:self.refresh_discovery(force=True)
        self.refresh_monitors()
        self.sample_sensor_health(now)
        if self.payload_sync:self.payload_sync()
        home=self.home_state();self.expire(now,home)
        hc=self.runtime.get("homecoming")
        may_write=cfg["operating_mode"]=="managed" and now-self.started>=settings["startup_grace_seconds"]
        if hc and hc<=now:
            if may_write:
                await self.set_home_state("active")
                special=self.runtime.pop("homecoming_special",None)
                if special and by_id(cfg["specials"],special["id"]) and special["end"]>now:
                    self.runtime["specials"][special["id"]]={"start":now,"end":special["end"]}
                    self.runtime["special_history"][special["id"]]={"start":now,"end":special["end"],"status":"scheduled","activated_at":now}
                self.runtime["homecoming"]=None;self.dirty=True;home=self.home_state()
            elif cfg["operating_mode"]!="managed":
                self.runtime["homecoming"]=None;self.runtime["homecoming_special"]=None;self.runtime["homecoming_missed"]=now;self.dirty=True
                self.decisions.append((now,"home",{"reason":"Homecoming not executed in Monitor Only or Paused"}))
        wrote=False;last_global=max(self.last_command.values(),default=0);self.next_dispatch=None
        for h in sorted(cfg["heads"],key=lambda h:self.last_command.get(h["id"],0)):
            ident=h["id"];s=self.state(h["entity_id"]);pref=effective_settings(cfg,h)
            mode=s.state if s else "unavailable"
            attrs=s.attributes if s else {}
            unit=self.system_unit();current=to_f(attrs.get("temperature"),unit)
            diagnostic=self.sensor_diagnostics(h,pref,now)
            room,source,age=self.read_room(h,pref,diagnostic["temperature"])
            occ=self.occupancy(h,pref,now)
            old=self.observed.get(ident)
            previous_command=self.runtime["commands"].get(ident)
            command,event=observe(previous_command,now,mode,current,pref)
            if command is not None:self.runtime["commands"][ident]=command
            if event:
                self.dirty=True
                self.command_event(h,now,event,command,room)
                if event=="confirmed":
                    plan=command.get("plan") or {}
                    if plan.get("ramping"):
                        self.runtime["ramps"][ident]={**{k:plan[k] for k in ("target_f","mode","started") if k in plan},"last_step_at":now,"next_at":now+pref["ramp_interval_minutes"]*60}
                    else:self.runtime["ramps"].pop(ident,None)
            changed=old is not None and current is not None and old[0] is not None and abs(current-old[0])>0.3 and old[1]==mode
            context_owned=bool(s and (s.context.id in self.owned_contexts or getattr(s.context,"parent_id",None) in self.owned_contexts))
            if changed and may_write and h["enabled"] and pref["manual_detection"] and home=="active" and mode in ("heat","cool") and 45<=current<=95:
                if safe_to_detect_override(command,now,self.last_command.get(ident,0),pref,context_owned) and not event:
                    # A known expected value (even an old echo) is not evidence of manual operation.
                    if not command or not command_confirmed(current,command.get("expected_f"),pref["confirmation_tolerance_f"]):
                        existing=self.runtime["overrides"].get(ident)
                        self.explicit_override(h,current,origin="external_setpoint_detected")
                        if existing and not pref["manual_reset_expiry"]:self.runtime["overrides"][ident]["expires"]=existing.get("expires")
                        self.command_event(h,now,"external_setpoint_detected",{"reported_f":current,"before_f":old[0]},room)
            self.observed[ident]=(current,mode)
            preview_only=cfg["operating_mode"]=="monitor" and not h["enabled"]
            decision=resolve(cfg,{**h,"enabled":True} if preview_only else h,mode,home,dt,occ,self.runtime["specials"],self.runtime["overrides"].get(ident))
            result={**decision,"entity_id":h["entity_id"],"name":h["name"],"mode":mode,
                    "room_f":room,"head_current_f":to_f(attrs.get("current_temperature"),unit),"sensor_source":source,"sensor_age_minutes":age,"setpoint_f":current,
                    "rated_heat_btu_h":h.get("rated_heat_btu_h"),"rated_cool_btu_h":h.get("rated_cool_btu_h"),
                    "command":{k:v for k,v in (command or {}).items() if k!="plan"},
                    "ramp_interval_minutes":pref["ramp_interval_minutes"],"ramp_strategy":pref["ramp_strategy"],
                    "measurements":diagnostic,"humidity":diagnostic["humidity"]["value"],
                    "sensor_delivery":{kind:self.relay.overview(h,kind,now) for kind in ("temperature","humidity")},
                    "occupied":occ,"hvac_action":attrs.get("hvac_action"),"ramping":False,"preview_only":preview_only,
                    "runtime_status":"monitor_only" if cfg["operating_mode"]=="monitor" else cfg["operating_mode"]}
            target=decision["desired_f"]
            if target is not None and current is not None:
                ext_temp=equipment_target(target,unit,attrs.get("min_temp"),attrs.get("max_temp"),attrs.get("target_temp_step"))
                safe_f=to_f(ext_temp,unit)
                result["effective_f"]=safe_f
                if safe_f is None:
                    result["runtime_status"]="equipment_limits_unknown"
                else:
                    prev=self.runtime["ramps"].get(ident) if may_write else None
                    plan=ramp_plan(mode,safe_f,current,room,now,pref,prev,decision["source"])
                    proposed=plan.get("planned_f",plan.get("next_f"))
                    planned_native=equipment_target(proposed,unit,attrs.get("min_temp"),attrs.get("max_temp"),attrs.get("target_temp_step")) if proposed is not None else None
                    result.update({"ramping":plan["ramping"],"ramp_status":plan["status"],"ramp_trigger":plan.get("trigger"),
                        "next_f":to_f(planned_native,unit),"raw_next_f":proposed,"next_at":plan.get("next_at"),"recovery_started":plan.get("started")})
                    phase=(command or {}).get("phase")
                    # An exhausted retry belongs to a particular policy target. A changed
                    # policy may supersede it; still wait for any in-flight write to settle.
                    if phase in ("retry_wait","cooldown","held") and not command_confirmed(safe_f,command.get("target_f"),1e-6):
                        command={**command,"phase":"cancelled","failure":"policy_target_changed","cancelled_at":now}
                        self.runtime["commands"][ident]=command;self.command_event(h,now,"superseded",command,room);self.dirty=True
                        phase="cancelled"
                        result["command"]={k:v for k,v in command.items() if k!="plan"}
                    result["confirmation_tolerance_f"]=pref["confirmation_tolerance_f"]
                    if phase in BUSY:
                        result["next_f"]=command.get("expected_f")
                        if phase in ("retry_wait","cooldown"):result["next_command_at"]=eligible_at(command,now,self.last_command.get(ident,0),last_global,pref,settings["command_spacing_seconds"])
                    if phase=="pending":result["runtime_status"]="awaiting_confirmation"
                    elif phase=="held":result["runtime_status"]="command_failure_hold"
                    elif not may_write:pass
                    elif self.val(h.get("standby_entity"))=="on" or self.val(h.get("defrost_entity"))=="on" or self.val(h.get("preheat_entity"))=="on":
                        result["runtime_status"]="equipment_standby_or_transition"
                    else:
                        if plan["status"]=="waiting_for_fresh_temperature" and plan["ramping"] and not prev:
                            # Freshness wait isn't an executed step. Do not advance the clock.
                            result["runtime_status"]=plan["status"]
                        step=plan.get("next_f")
                        # Retry the same equipment request, not a new room-anchored step.
                        if phase in ("retry_wait","cooldown") and step is not None:
                            step=command.get("expected_f")
                            plan=command.get("plan") or plan
                        native=equipment_target(step,unit,attrs.get("min_temp"),attrs.get("max_temp"),attrs.get("target_temp_step")) if step is not None else None
                        expected=to_f(native,unit) if native is not None else None
                        already_applied=phase=="confirmed" and command.get("mode")==mode and command_confirmed(expected,command.get("expected_f"),1e-6) and command_confirmed(current,expected,pref["confirmation_tolerance_f"])
                        # Keep the original write deadband independent of confirmation tolerance;
                        # a 0.5°F requested change must still be sent even if tolerance is 0.6°F.
                        if expected is not None and abs(expected-current)>0.26 and not already_applied:
                            due=eligible_at(command,now,self.last_command.get(ident,0),last_global,pref,settings["command_spacing_seconds"])
                            if due is not None and due<=now and not wrote:
                                live=self.state(h["entity_id"])
                                if not live or live.state!=mode or self.config["operating_mode"]!="managed" or to_f(live.attributes.get("temperature"),unit)!=current:continue
                                context=Context()
                                if len(self.owned_contexts)>512:self.owned_contexts.clear()
                                self.owned_contexts.add(context.id)
                                record=attempted(command,now,mode,expected,native,current,plan,safe_f,pref)
                                self.runtime["commands"][ident]=record;self.last_command[ident]=now;last_global=now;wrote=True;self.dirty=True
                                self.command_event(h,now,"command_sent",record,room)
                                try:
                                    await self.hass.services.async_call("climate","set_temperature",{"entity_id":h["entity_id"],"temperature":native},blocking=True,context=context)
                                    result["runtime_status"]="command_sent"
                                except Exception:
                                    record=failed(record,time.time(),pref,"service_call_failed");self.runtime["commands"][ident]=record
                                    result["runtime_status"]="command_"+record["phase"];self.command_event(h,time.time(),"service_call_failed",record,room)
                                    _LOGGER.exception("Setpoint command failed")
                                result["command"]={k:v for k,v in record.items() if k!="plan"}
                            else:
                                if due is not None:
                                    due=max(due,last_global+settings["command_spacing_seconds"] if wrote else due)
                                    self.next_dispatch=due if self.next_dispatch is None else min(due,self.next_dispatch)
                                    result["next_command_at"]=due
                                result["runtime_status"]="command_"+phase if phase in ("retry_wait","cooldown") else "command_spacing"
                        elif not plan["ramping"]:
                            if phase in ("retry_wait","cooldown"):
                                self.runtime["commands"][ident]={**command,"phase":"cancelled","failure":"no_longer_needed"};self.dirty=True
                            if self.runtime["ramps"].pop(ident,None):self.dirty=True
                            result["runtime_status"]="at_setpoint"
                        else:result["runtime_status"]=plan["status"]
            previous=self.status.get(ident)
            if previous is None or any(previous.get(k)!=result.get(k) for k in ("desired_f","source","reason","ramping","runtime_status","next_f")):
                self.decisions.append((now,ident,result.copy()))
            self.status[ident]=result
        self.status={i:v for i,v in self.status.items() if any(h["id"]==i for h in cfg["heads"])}
        if self.dirty:await self.save()
        if self.payload_sync:self.payload_sync()
        await self.collect(now)

    def command_event(self,h,now,event,record,room):
        data={k:v for k,v in record.items() if k!="plan"}
        pump=by_id(self.config["pumps"],h.get("pump"))
        data.update({"event_type":event,"name":h["name"],"entity_id":h["entity_id"],"pump":h.get("pump"),"room_f":room,
                     "power_w":self.power(pump.get("power_entity")) if pump else None,"reason":event})
        if pump:
            states=[self.state(q["entity_id"]) for q in self.config["heads"] if q.get("pump")==pump["id"]]
            data["active_heads"]=sum(x.attributes.get("hvac_action") in ("heating","cooling") for x in states if x)
        if self.config["settings"]["telemetry_enabled"]:self.decisions.append((now,h["id"],data))

    def retry_failed(self,head_id=None):
        for ident,record in list(self.runtime["commands"].items()):
            if (head_id is None or ident==head_id) and record.get("phase") in ("retry_wait","cooldown","held"):
                # Retain the last expected value for echo attribution; allow a new attempt.
                self.runtime["commands"][ident]={**record,"phase":"reconciled","retry_at":None};self.dirty=True

    def entity_snapshot(self,e):
        s=self.state(e)
        if not s:return {"state":None}
        return {"state":s.state if s.state not in ("unavailable","unknown") else None,
                "unit":s.attributes.get("unit_of_measurement"),"position":s.attributes.get("current_position"),
                "last_reported":str(getattr(s,"last_reported",s.last_updated))}
    def meter_state(self,e):
        s=self.state(e)
        if not s:return None
        ts=getattr(s,"last_reported",s.last_updated).timestamp()
        return s if time.time()-ts<=self.config["settings"]["meter_stale_minutes"]*60 else None
    def power(self,e):
        s=self.meter_state(e);n=number(s.state) if s else None
        if n is None or n<0:return None
        u=s.attributes.get("unit_of_measurement")
        return n if u=="W" else n*1000 if u=="kW" else None
    def energy(self,e):
        s=self.meter_state(e);n=number(s.state) if s else None
        if n is None or n<0:return None
        u=s.attributes.get("unit_of_measurement")
        return n if u=="kWh" else n/1000 if u=="Wh" else None

    async def collect(self,now):
        settings=self.config["settings"]
        if not settings["telemetry_enabled"]:
            self.events.clear();self.decisions.clear();return
        # Timestamp the actual collection rather than the earlier policy evaluation.
        now=time.time()
        bucket=int(now)//300*300
        if bucket==self.last_bucket:return
        self.last_bucket=bucket;samples=[]
        for h in self.config["heads"]:
            st=self.status.get(h["id"],{});discover=self.discovery.get(h["id"],{})
            state=self.state(h["entity_id"])
            v={**st,"floor":self.head_floor(h),"pump":h.get("pump"),"sampled_at":now,
                "entity_id":h["entity_id"],"mode":state.state if state else "unavailable",
                "hvac_action":state.attributes.get("hvac_action") if state else None,
                "setpoint_f":to_f(state.attributes.get("temperature"),self.system_unit()) if state else None,
                "head_current_f":to_f(state.attributes.get("current_temperature"),self.system_unit()) if state else None,
                "rated_heat_btu_h":h.get("rated_heat_btu_h"),"rated_cool_btu_h":h.get("rated_cool_btu_h"),
                "humidity":st.get("humidity")}
            if settings["occupancy_telemetry"]:
                v["occupancy_entities"]={e:self.entity_snapshot(e) for e in set(h.get("occupancy_entities",[])+discover.get("occupancy_entities",[]))}
            else:v.pop("occupied",None)
            if settings["cover_telemetry"]:
                v["covers"]={e:self.entity_snapshot(e) for e in set(h.get("cover_entities",[])+discover.get("cover_entities",[]))}
                v["openings"]={e:self.entity_snapshot(e) for e in set(h.get("opening_entities",[])+discover.get("opening_entities",[]))}
            for k in ("standby_entity","internal_entity","defrost_entity","preheat_entity"):
                v[k]=self.val(h.get(k))
            samples.append(("head",h["id"],v))
        if settings["energy_telemetry"]:
            for p in self.config["pumps"]:
                samples.append(("pump",p["id"],{"power_w":self.power(p.get("power_entity")),"energy_kwh":self.energy(p.get("energy_entity")),
                    **self.outdoor(p),"sampled_at":now,"energy_entity":p.get("energy_entity"),
                    "head_ids":[h["id"] for h in self.config["heads"] if h.get("pump")==p["id"]]}))
        if settings["weather_telemetry"]:
            s=self.state(self.config.get("weather_entity"));weather={}
            if s:
                weather={k:s.attributes.get(k) for k in ("temperature","temperature_unit","humidity","wind_speed","wind_speed_unit","wind_bearing","cloud_coverage","pressure","visibility")}
                weather["condition"]=s.state
                weather["temperature_f"]=to_f(weather.get("temperature"),weather.get("temperature_unit"))
            weather["sensors"]={e:self.entity_snapshot(e) for e in self.config["environment_entities"]}
            sun=self.state("sun.sun")
            if sun:weather["sun"]={k:sun.attributes.get(k) for k in ("elevation","azimuth","rising")}
            samples.append(("environment","weather",weather))
        if settings["erv_telemetry"] and self.config["erv_entities"]:
            samples.append(("erv","ventilation",{e:self.entity_snapshot(e) for e in self.config["erv_entities"]}))
        events,self.events=self.events,[];decisions,self.decisions=self.decisions,[]
        try:
            self.storage_status=await self.hass.async_add_executor_job(self.telemetry.append,bucket,self.config["revision"],samples,events,decisions,settings)
        except Exception as exc:
            self.storage_status={"error":str(exc)}
            _LOGGER.warning("Telemetry unavailable: %s",exc)
