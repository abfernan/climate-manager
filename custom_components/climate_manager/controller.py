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
                     number, to_f, from_f, by_id, next_boundary, assert_temp)
from .telemetry import Telemetry

_LOGGER=logging.getLogger(__name__)

class Controller:
    def __init__(self,hass):
        self.hass=hass
        self.store=Store(hass,SCHEMA,DOMAIN+".state")
        self.config=default_config()
        self.runtime={"specials":{},"overrides":{},"ramps":{},"homecoming":None}
        self.versions=[]
        self.status={}
        self.pending={}
        self.observed={}
        self.last_command={}
        self.blocked={}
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
        self.unsub=[]
        self.closed=False

    async def start(self):
        data=await self.store.async_load()
        if data:
            self.config=validate_config(data["config"])
            self.runtime={**self.runtime,**data.get("runtime",{})}
            self.versions=data.get("versions",[])
        else:
            await self.save()
        self.refresh_discovery()
        self.unsub.append(async_track_time_interval(self.hass,self._timer,timedelta(seconds=15)))
        self.unsub.append(self.hass.bus.async_listen(EVENT_STATE_CHANGED,self.on_state_change))
        self.hass.async_create_task(self.tick())

    async def stop(self):
        self.closed=True
        for unsub in self.unsub:unsub()
        self.unsub.clear()
        async with self.lock:
            await self.save()

    async def save(self):
        await self.store.async_save({"config":self.config,"runtime":self.runtime,"versions":self.versions[-30:]})
        self.dirty=False

    async def change_config(self,new,revision):
        async with self.lock:
            if revision!=self.config["revision"]:raise ValueError("Configuration changed elsewhere. Reload before saving.")
            new=deepcopy(new);validate_config(new)
            # Reservations: later-stage controls cannot silently become active.
            if new["settings"]["adaptive_recovery_enabled"] or new["settings"]["demand_management_enabled"]:
                raise ValueError("Adaptive recovery and demand management are not implemented in this release")
            old=self.config
            new["revision"]=old["revision"]+1
            versions=(self.versions+[{"saved_at":time.time(),"config":deepcopy(old)}])[-30:]
            await self.store.async_save({"config":new,"runtime":self.runtime,"versions":versions})
            self.config=new;self.versions=versions
            ids={h["id"] for h in new["heads"]}
            for k in ("overrides","ramps"):
                self.runtime[k]={i:v for i,v in self.runtime[k].items() if i in ids}
            self.runtime["specials"]={i:v for i,v in self.runtime["specials"].items() if by_id(new["specials"],i)}
            self.started=time.time() # new startup grace after every config commit
            self.pending.clear();self.observed.clear();self.blocked.clear()
            self.runtime["ramps"].clear() # re-anchor safely under updated policy
            self.refresh_discovery()
            await self.save()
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
        base=h["entity_id"].removeprefix("climate.").removesuffix("_climate")
        suffix="temperature" if key=="temperature_entity" else "humidity"
        s=self.state(f"sensor.{base}_remote_{suffix}")
        e=s.attributes.get("source_entity_id") if s else None
        return e if isinstance(e,str) and e.startswith("sensor.") else None

    def sensor_temp(self,entity,stale):
        s=self.state(entity)
        if not s:return None,None
        stamp=getattr(s,"last_reported",None) or s.last_updated
        age=max(0,time.time()-stamp.timestamp())/60
        f=to_f(s.state,s.attributes.get("unit_of_measurement"))
        return (f if f is not None and 20<=f<=120 and age<=stale else None),age

    def read_room(self,h,settings):
        e=self.actual_sensor(h,"temperature_entity")
        f,age=self.sensor_temp(e,settings["stale_minutes"])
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

    def inventory(self):
        reg=er.async_get(self.hass);devices=dr.async_get(self.hass);areas=ar.async_get(self.hass)
        out=[]
        for s in self.hass.states.async_all():
            e=reg.async_get(s.entity_id)
            dev=devices.async_get(e.device_id) if e and e.device_id else None
            aid=(e.area_id if e else None) or (dev.area_id if dev else None)
            area=areas.async_get_area(aid) if aid else None
            out.append({"entity_id":s.entity_id,"name":s.name,"domain":s.domain,
                        "area_id":aid,"area":area.name if area else "",
                        "floor_id":getattr(area,"floor_id",None),"device_id":e.device_id if e else None,
                        "device_class":s.attributes.get("device_class"),"unit":s.attributes.get("unit_of_measurement")})
        return out

    def refresh_discovery(self):
        inv=self.inventory();lookup={x["entity_id"]:x for x in inv}
        tracked=set();d={}
        for h in self.config["heads"]:
            item=lookup.get(h["entity_id"],{})
            area=h.get("area_id") or item.get("area_id")
            found={"area_id":area,"floor_id":item.get("floor_id"),"area":item.get("area",""),
                   "cover_entities":[],"occupancy_entities":[],"opening_entities":[]}
            if area:
                for e in inv:
                    if e["area_id"]!=area:continue
                    if e["domain"]=="cover" and e["device_class"] in ("blind","shade","curtain","shutter","awning","window"):
                        found["cover_entities"].append(e["entity_id"])
                    if e["domain"]=="binary_sensor" and e["device_class"] in ("occupancy","presence","motion"):
                        found["occupancy_entities"].append(e["entity_id"])
                    if e["domain"]=="binary_sensor" and e["device_class"] in ("window","door","opening"):
                        found["opening_entities"].append(e["entity_id"])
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

    def explicit_override(self,h,temperature,duration=None,next_schedule=None):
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
            "until_schedule":bool(next_schedule)}
        self.runtime["ramps"].pop(h["id"],None);self.dirty=True

    def expire(self,now,home):
        for ident,s in list(self.runtime["specials"].items()):
            if s.get("end") is not None and s["end"]<=now:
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
        if not self.closed and time.time()-self.last_eval>=self.config["settings"]["evaluation_seconds"]:
            await self.tick()

    async def tick(self):
        if self.closed or self.lock.locked():return
        async with self.lock:
            try:await self._tick()
            except Exception:
                _LOGGER.exception("Controller evaluation failed; no further commands in this evaluation")

    async def _tick(self):
        now=time.time();self.last_eval=now;cfg=self.config;settings=cfg["settings"];dt=dt_util.now()
        if now-self.last_discovery>=settings["discovery_hours"]*3600:self.refresh_discovery()
        home=self.home_state();self.expire(now,home)
        hc=self.runtime.get("homecoming")
        may_write=cfg["operating_mode"]=="managed" and now-self.started>=settings["startup_grace_seconds"]
        if hc and hc<=now:
            if may_write:
                await self.set_home_state("active")
                self.runtime["homecoming"]=None;self.dirty=True;home=self.home_state()
            elif cfg["operating_mode"]!="managed":
                self.runtime["homecoming"]=None;self.runtime["homecoming_missed"]=now;self.dirty=True
                self.decisions.append((now,"home",{"reason":"Homecoming not executed in Monitor Only or Paused"}))
        wrote=False;last_global=max(self.last_command.values(),default=0)
        for h in cfg["heads"]:
            ident=h["id"];s=self.state(h["entity_id"]);pref=effective_settings(cfg,h)
            mode=s.state if s else "unavailable"
            attrs=s.attributes if s else {}
            unit=self.system_unit();current=to_f(attrs.get("temperature"),unit)
            room,source,age=self.read_room(h,pref)
            occ=self.occupancy(h,pref,now)
            old=self.observed.get(ident)
            pending=self.pending.get(ident)
            # Acknowledge native quantized temperature. No repeat retries on silent failure.
            if pending:
                if current is not None and abs(current-pending["target_f"])<=0.26:
                    self.pending.pop(ident,None);pending=None
                elif now-pending["sent"]>90:
                    self.pending.pop(ident,None);pending=None;self.blocked[ident]="Command not confirmed; inspect and reconcile"
            changed=old is not None and current is not None and old[0] is not None and abs(current-old[0])>0.3 and old[1]==mode
            if changed and not pending and may_write and h["enabled"] and pref["manual_detection"] and home=="active":
                # An acknowledged echo must never be interpreted as a manual change.
                last=self.last_command.get(ident,0)
                if now-last>90 and mode in ("heat","cool") and 45<=current<=95 and not (s and s.context.id in self.owned_contexts):
                    existing=self.runtime["overrides"].get(ident)
                    self.explicit_override(h,current)
                    if existing and not pref["manual_reset_expiry"]:
                        self.runtime["overrides"][ident]["expires"]=existing.get("expires")
            self.observed[ident]=(current,mode)
            preview_only=cfg["operating_mode"]=="monitor" and not h["enabled"]
            decision=resolve(cfg,{**h,"enabled":True} if preview_only else h,mode,home,dt,occ,self.runtime["specials"],self.runtime["overrides"].get(ident))
            result={**decision,"entity_id":h["entity_id"],"name":h["name"],"mode":mode,
                    "room_f":room,"sensor_source":source,"sensor_age_minutes":age,"setpoint_f":current,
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
                    result.update({"ramping":plan["ramping"],"ramp_status":plan["status"],"next_f":plan.get("next_f"),"next_at":plan.get("next_at")})
                    if ident in self.blocked:result["runtime_status"]=self.blocked[ident]
                    elif pending:result["runtime_status"]="awaiting_confirmation"
                    elif may_write:
                        if self.val(h.get("standby_entity"))=="on" or self.val(h.get("defrost_entity"))=="on" or self.val(h.get("preheat_entity"))=="on":
                            result["runtime_status"]="equipment_standby_or_transition"
                        else:
                            if plan["status"]=="waiting_for_fresh_temperature" and plan["ramping"]:
                                self.runtime["ramps"][ident]={k:plan[k] for k in ("target_f","mode","started","next_at")};self.dirty=True
                            step=plan.get("next_f")
                            native=equipment_target(step,unit,attrs.get("min_temp"),attrs.get("max_temp"),attrs.get("target_temp_step")) if step is not None else None
                            if native is not None and abs(to_f(native,unit)-current)>0.26:
                                if not wrote and now-last_global>=settings["command_spacing_seconds"] and now-self.last_command.get(ident,0)>=300:
                                    context=Context()
                                    if len(self.owned_contexts)>512:self.owned_contexts.clear()
                                    self.owned_contexts.add(context.id)
                                    # Recheck before sending, never change a unit's mode or power.
                                    live=self.state(h["entity_id"])
                                    if not live or live.state!=mode or self.config["operating_mode"]!="managed" or to_f(live.attributes.get("temperature"),unit)!=current:continue
                                    self.pending[ident]={"target_f":to_f(native,unit),"sent":now}
                                    self.last_command[ident]=now;wrote=True
                                    try:
                                        await self.hass.services.async_call("climate","set_temperature",{"entity_id":h["entity_id"],"temperature":native},blocking=True,context=context)
                                        result["runtime_status"]="command_sent"
                                        if plan["ramping"]:
                                            self.runtime["ramps"][ident]={k:plan[k] for k in ("target_f","mode","started","next_at")}
                                        else:self.runtime["ramps"].pop(ident,None)
                                        self.dirty=True
                                    except Exception:
                                        self.pending.pop(ident,None);self.blocked[ident]="Command failed; inspect and reconcile"
                                        result["runtime_status"]=self.blocked[ident];_LOGGER.exception("Setpoint command failed")
                                else:result["runtime_status"]="command_spacing"
                            elif not plan["ramping"]:
                                if self.runtime["ramps"].pop(ident,None):self.dirty=True
                                result["runtime_status"]="at_setpoint"
                            else:result["runtime_status"]=plan["status"]
            previous=self.status.get(ident)
            if previous is None or any(previous.get(k)!=result.get(k) for k in ("desired_f","source","reason","ramping","runtime_status","next_f")):
                self.decisions.append((now,ident,result.copy()))
            self.status[ident]=result
        self.status={i:v for i,v in self.status.items() if any(h["id"]==i for h in cfg["heads"])}
        if self.dirty:await self.save()
        await self.collect(now)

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
        bucket=int(now)//300*300
        if bucket==self.last_bucket:return
        self.last_bucket=bucket;samples=[]
        for h in self.config["heads"]:
            st=self.status.get(h["id"],{});discover=self.discovery.get(h["id"],{})
            v={**st,"floor":h.get("floor"),"pump":h.get("pump"),"sampled_at":now,
                "humidity":number(self.val(self.actual_sensor(h,"humidity_entity")))}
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
                s=self.state(p.get("outdoor_entity"))
                samples.append(("pump",p["id"],{"power_w":self.power(p.get("power_entity")),"energy_kwh":self.energy(p.get("energy_entity")),
                    "outdoor_f":to_f(s.state,s.attributes.get("unit_of_measurement")) if s else None,"sampled_at":now}))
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
