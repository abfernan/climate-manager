"""Climate Manager integration: a local, admin-authorized controller and panel."""
from __future__ import annotations
import base64
from copy import deepcopy
from datetime import datetime, timezone, timedelta
from pathlib import Path
import time
import logging
import voluptuous as vol
from homeassistant.core import SupportsResponse
from homeassistant.helpers import entity_registry as er
from .sensor import payload_unique_id, policy_unique_id
from homeassistant.exceptions import HomeAssistantError
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.util import dt as dt_util
from .const import DOMAIN, VERSION, PANEL
from .controller import Controller
from .equipment import indoor_statistics
from .policy import by_id, validate_config, resolve, period_for, effective_settings, number, ramp_plan

_LOGGER=logging.getLogger(__name__)
ASSET_PATH="/climate_manager_assets"
SVC_QUERIES=("get_heads","get_head","get_heat_pumps","get_heat_pump","get_profiles","get_floors",
             "get_policy","get_special_schedules","get_health","simulate_policy")
SVC_CONTROLS=("set_home_state","activate_special_schedule","deactivate_special_schedule","set_manual_override",
              "clear_manual_override","schedule_homecoming","reconcile","evaluate_now","retry_failed_commands","resume_all_schedules","deactivate_all_schedules","extend_special_schedule")

def controller(hass):
    c=hass.data.get(DOMAIN,{}).get("controller")
    if c is None:raise HomeAssistantError("Climate Manager is not configured")
    return c

def check_ws(connection,msg):
    if not connection.user.is_admin:
        connection.send_error(msg["id"],"unauthorized","Administrator access required")
        return False
    return True

def result_error(connection,msg,exc):
    _LOGGER.debug("Climate Manager request rejected: %s",exc)
    connection.send_error(msg["id"],"invalid_request",str(exc))

def current_view(c,include_inventory=True):
    pumps=[]
    for p in c.config["pumps"]:
        attached=[h for h in c.config["heads"] if h.get("pump")==p["id"]]
        heat=[h["id"] for h in attached if c.val(h["entity_id"])=="heat"]
        cool=[h["id"] for h in attached if c.val(h["entity_id"])=="cool"]
        active_modes=set()
        for h in attached:
            s=c.state(h["entity_id"])
            if not s:continue
            action=s.attributes.get("hvac_action")
            if action=="heating":active_modes.add("heat")
            if action=="cooling":active_modes.add("cool")
        indoor=indoor_statistics(c.read_room(h,effective_settings(c.config,h))[0] for h in attached)
        pumps.append({**p,**indoor,"heads":[h["id"] for h in attached],"conflict":bool(heat and cool),
          "observed_mode":next(iter(active_modes)) if len(active_modes)==1 else "unknown",
          "power_w":c.power(p.get("power_entity")),"energy_kwh":c.energy(p.get("energy_entity")),**c.outdoor(p)})
    view={"version":VERSION,"config":c.config,"runtime":c.runtime,"status":c.status,"pumps":pumps,
            "home_state":c.home_state(),"discovery":c.discovery,"save_duration_ms":c.save_duration_ms,
            "storage":c.storage_status,"history": [{"revision":x["config"]["revision"],"saved_at":x["saved_at"]} for x in c.versions]}
    reg=er.async_get(c.hass)
    view["payload_entities"]={h["id"]:{kind:reg.async_get_entity_id("sensor",DOMAIN,payload_unique_id(h["entity_id"],kind))
                           for kind in ("temperature","humidity")} for h in c.config["heads"]}
    view["policy_entities"]={h["id"]:reg.async_get_entity_id("sensor",DOMAIN,policy_unique_id(h["entity_id"])) for h in c.config["heads"]}
    view["sensor_delivery"]={h["id"]:{kind:c.relay.overview(h,kind) for kind in ("temperature","humidity")} for h in c.config["heads"]}
    view["esphome_links"]={h["id"]:c.esphome_links(h,True) for h in c.config["heads"]}
    view["legacy_migration"]=c.migration_preview()
    view["resolved_mappings"]={h["id"]:{kind:c.measurement(h,kind,effective_settings(c.config,h)) for kind in ("temperature","humidity")} for h in c.config["heads"]}
    if include_inventory:view["inventory"]=c.inventory()
    return view

def query(c,name,data):
    cfg=c.config
    if name=="get_heads":
        hs=list(cfg["heads"])
        for key in ("profile","floor","pump","enabled"):
            if key in data:
                v=data[key]
                if key=="profile":
                    p=next((x for x in cfg["profiles"] if v in (x["id"],x["name"])),None)
                    v=p["id"] if p else v
                if key=="pump":
                    p=next((x for x in cfg["pumps"] if v in (x["id"],x["name"])),None)
                    v=p["id"] if p else v
                hs=[h for h in hs if (c.head_floor(h) if key=="floor" else h.get(key))==v]
        if "hvac_mode" in data:hs=[h for h in hs if c.val(h["entity_id"])==data["hvac_mode"]]
        return {"count":len(hs),"entity_ids":[h["entity_id"] for h in hs],"heads":hs}
    if name=="get_head":
        h=c.find_head(data.get("entity_id") or data.get("head"))
        if not h:raise ValueError("Unknown head")
        p=by_id(cfg["profiles"],h["profile"])
        return {**h,"effective_floor":c.head_floor(h),"profile_id":h["profile"],"profile":p["name"],"status":c.status.get(h["id"],{}),"sensor_delivery":{kind:c.relay.overview(h,kind) for kind in ("temperature","humidity")}}
    if name=="get_heat_pumps":return {"pumps":current_view(c)["pumps"]}
    if name=="get_heat_pump":
        p=next((x for x in current_view(c)["pumps"] if data.get("pump") in (x["id"],x["name"])),None)
        if p is None:raise ValueError("Unknown heat pump")
        return p
    if name=="get_profiles":return {"profiles":cfg["profiles"]}
    if name=="get_floors":
        return {"floors":sorted({c.head_floor(h) for h in cfg["heads"] if c.head_floor(h)}|{f for p in cfg["pumps"] for f in p.get("floors",[])})}
    if name=="get_policy":
        h=c.find_head(data.get("entity_id") or data.get("head"))
        if not h:raise ValueError("Unknown head")
        return {"status":c.status.get(h["id"],{}),"sensor_delivery":{kind:c.relay.overview(h,kind) for kind in ("temperature","humidity")}}
    if name=="get_special_schedules":return {"specials":cfg["specials"],"runtime":c.runtime["specials"]}
    if name=="get_health":
        return {"sensor_diagnostics":{k:v.get("measurements",{}) for k,v in c.status.items()},
                "heads":{k:v for k,v in c.status.items() if v.get("sensor_source")=="unavailable" or v.get("mode") in ("unavailable","unknown") or "failed" in v.get("runtime_status","") or v.get("runtime_status") in ("command_failure_hold","command_retry_wait","command_cooldown","awaiting_confirmation")},
                "storage":c.storage_status,"conflicts":[p for p in current_view(c)["pumps"] if p["conflict"]]}
    if name=="simulate_policy":
        draft=data.get("config") or cfg;validate_config(draft)
        dt=datetime.fromisoformat(data["datetime"]) if data.get("datetime") else dt_util.now()
        if dt.tzinfo is None:dt=dt.replace(tzinfo=dt_util.now().tzinfo)
        dt=dt.astimezone(dt_util.now().tzinfo)
        active=deepcopy(c.runtime["specials"])
        for ident in data.get("special_ids",[]):
            if not by_id(draft["specials"],ident):raise ValueError("Unknown Special Schedule")
            active[ident]={"start":dt.timestamp()-1,"end":None}
        if data.get("special_ids") is not None:
            active={k:v for k,v in active.items() if k in data["special_ids"]}
        hs=draft["heads"]
        if data.get("entity_id"):hs=[h for h in hs if h["entity_id"]==data["entity_id"]]
        decisions=[]
        for h in hs:
            mode=data.get("hvac_mode") or c.val(h["entity_id"])
            decision=resolve(draft,{**h,"enabled":True},mode,data.get("home_state") or c.home_state(),dt,data.get("occupied",c.status.get(h["id"],{}).get("occupied")),active,c.runtime["overrides"].get(h["id"]))
            st=c.status.get(h["id"],{})
            plan=ramp_plan(mode,decision["desired_f"],st.get("setpoint_f"),st.get("room_f"),dt.timestamp(),effective_settings(draft,h),source=decision["source"])
            decisions.append({"entity_id":h["entity_id"],"name":h["name"],**decision,"recovery_preview":plan})
        return {"decisions":decisions}
    raise ValueError("Unknown query")

async def control(c,name,data):
    async with c.lock:
        if name=="set_home_state":await c.set_home_state(data["home_state"])
        elif name=="activate_special_schedule":
            ident=data["special_id"];s=by_id(c.config["specials"],ident)
            if not s:raise ValueError("Unknown Special Schedule")
            start=number(data.get("start",time.time()))
            duration=number(data.get("duration_minutes",s["default_minutes"]))
            end=data.get("end")
            if start is None or duration is None:raise ValueError("Invalid schedule timing")
            if end is not None and number(end) is None:raise ValueError("Invalid expiry")
            end=number(end) if end is not None else start+duration*60 if duration else None
            if duration<0 or duration>525600 or start<0 or start>time.time()+366*86400 or (end is not None and (end<=max(start,time.time()) or end-start>366*86400)):raise ValueError("Invalid schedule timing")
            c.runtime["specials"][ident]={"start":start,"end":end}
            c.runtime["special_history"][ident]={"start":start,"end":end,"status":"scheduled","activated_at":time.time()}
        elif name in ("deactivate_special_schedule","deactivate_all_schedules"):
            ids=list(c.runtime["specials"]) if name=="deactivate_all_schedules" else [data["special_id"]]
            for ident in ids:
                run=c.runtime["specials"].pop(ident,None)
                if run:c.runtime["special_history"][ident]={**run,"status":"deactivated","ended":time.time()}
        elif name=="extend_special_schedule":
            ident=data["special_id"]; run=c.runtime["specials"].get(ident); duration=number(data.get("duration_minutes"))
            if not run or run.get("end") is None or run["end"]<=time.time() or duration is None or not 1<=duration<=525600 or run["end"]+duration*60-time.time()>366*86400:raise ValueError("Choose an active finite schedule and a valid duration")
            run["end"]+=duration*60
            c.runtime["special_history"][ident]={**run,"status":"extended","activated_at":time.time()}
        elif name=="set_manual_override":
            h=c.find_head(data["entity_id"])
            if not h:raise ValueError("Unknown head")
            c.explicit_override(h,data["temperature_f"],data.get("duration_minutes"),data.get("next_schedule"))
        elif name=="clear_manual_override":
            h=c.find_head(data["entity_id"])
            if not h:raise ValueError("Unknown head")
            c.runtime["overrides"].pop(h["id"],None);c.runtime["ramps"].pop(h["id"],None)
            c.retry_failed(h["id"])
        elif name=="resume_all_schedules":
            c.runtime["overrides"].clear();c.runtime["ramps"].clear();c.retry_failed()
        elif name=="schedule_homecoming":
            t=data.get("start")
            if t is not None and (number(t) is None or not time.time()<number(t)<time.time()+366*86400):raise ValueError("Choose a future recovery start")
            special_run=None
            if t is not None and data.get("special_id"):
                ident=data["special_id"];end=number(data.get("end"))
                special=by_id(c.config["specials"],ident)
                if not special or "active" not in special["states"] or end is None or not number(t)<end<number(t)+366*86400:raise ValueError("Choose an Active-eligible Special Schedule and expiry after recovery start")
                special_run={"id":ident,"end":end}
            c.runtime["homecoming"]=number(t)
            c.runtime["homecoming_special"]=special_run
        elif name in ("reconcile","retry_failed_commands"):
            h=c.find_head(data["entity_id"]) if data.get("entity_id") else None
            if data.get("entity_id") and not h:raise ValueError("Unknown head")
            c.retry_failed(h["id"] if h else None)
        elif name=="evaluate_now":pass
        else:raise ValueError("Unknown control action")
        if name!="evaluate_now":await c.save()
    await c.tick()
    return {"ok":True}

@websocket_api.websocket_command({vol.Required("type"):DOMAIN+"/get",vol.Optional("inventory",default=True):bool})
@websocket_api.async_response
async def ws_get(hass,connection,msg):
    if not check_ws(connection,msg):return
    try:connection.send_result(msg["id"],current_view(controller(hass),msg["inventory"]))
    except Exception as exc:result_error(connection,msg,exc)

@websocket_api.websocket_command({vol.Required("type"):DOMAIN+"/save",vol.Required("config"):dict,vol.Required("revision"):int})
@websocket_api.async_response
async def ws_save(hass,connection,msg):
    if not check_ws(connection,msg):return
    try:
        c=controller(hass);await c.change_config(msg["config"],msg["revision"])
        connection.send_result(msg["id"],current_view(c))
    except Exception as exc:result_error(connection,msg,exc)

@websocket_api.websocket_command({vol.Required("type"):DOMAIN+"/query",vol.Required("action"):vol.In(SVC_QUERIES),vol.Optional("data",default={}):dict})
@websocket_api.async_response
async def ws_query(hass,connection,msg):
    if not check_ws(connection,msg):return
    try:connection.send_result(msg["id"],query(controller(hass),msg["action"],msg["data"]))
    except Exception as exc:result_error(connection,msg,exc)

@websocket_api.websocket_command({vol.Required("type"):DOMAIN+"/control",vol.Required("action"):vol.In(SVC_CONTROLS),vol.Optional("data",default={}):dict})
@websocket_api.async_response
async def ws_control(hass,connection,msg):
    if not check_ws(connection,msg):return
    try:connection.send_result(msg["id"],await control(controller(hass),msg["action"],msg["data"]))
    except Exception as exc:result_error(connection,msg,exc)

@websocket_api.websocket_command({vol.Required("type"):DOMAIN+"/select_temperature_source",vol.Required("head_id"):str,vol.Required("option"):str})
@websocket_api.async_response
async def ws_select_temperature_source(hass,connection,msg):
    if not check_ws(connection,msg):return
    try:
        c=controller(hass)
        await c.select_temperature_source(msg["head_id"],msg["option"])
        connection.send_result(msg["id"],current_view(c))
    except Exception as exc:result_error(connection,msg,exc)

@websocket_api.websocket_command({vol.Required("type"):DOMAIN+"/rediscover"})
@websocket_api.async_response
async def ws_rediscover(hass,connection,msg):
    if not check_ws(connection,msg):return
    try:
        c=controller(hass);c.refresh_discovery(force=True);connection.send_result(msg["id"],current_view(c))
    except Exception as exc:result_error(connection,msg,exc)

@websocket_api.websocket_command({vol.Required("type"):DOMAIN+"/sensor_overview"})
@websocket_api.async_response
async def ws_sensor_overview(hass,connection,msg):
    if not check_ws(connection,msg):return
    try:connection.send_result(msg["id"],controller(hass).sensor_overview())
    except Exception as exc:result_error(connection,msg,exc)

@websocket_api.websocket_command({vol.Required("type"):DOMAIN+"/energy_overview",vol.Optional("period",default="today"):vol.In(("today","yesterday","week"))})
@websocket_api.async_response
async def ws_energy_overview(hass,connection,msg):
    if not check_ws(connection,msg):return
    try:
        c=controller(hass)
        now=dt_util.now();midnight=now.replace(hour=0,minute=0,second=0,microsecond=0)
        period=msg["period"]
        start=midnight-timedelta(days=1 if period=="yesterday" else 6 if period=="week" else 0)
        end=midnight if period=="yesterday" else now
        ids=[p["id"] for p in c.config["pumps"]]
        result=await hass.async_add_executor_job(c.telemetry.energy_overview,ids,start.timestamp(),end.timestamp())
        result.update({"period":period,"start":start.isoformat(),"end":end.isoformat()})
        connection.send_result(msg["id"],result)
    except Exception as exc:result_error(connection,msg,exc)

@websocket_api.websocket_command({vol.Required("type"):DOMAIN+"/pump_detail",vol.Required("pump"):str,vol.Required("start"):vol.Coerce(float),vol.Required("end"):vol.Coerce(float)})
@websocket_api.async_response
async def ws_pump_detail(hass,connection,msg):
    if not check_ws(connection,msg):return
    try:
        c=controller(hass);start,end=number(msg["start"]),number(msg["end"])
        if not by_id(c.config["pumps"],msg["pump"]) or start is None or end is None or not 0<end-start<=7*86400+3600 or end>time.time()+600:raise ValueError("Choose a valid heat pump and up to seven days")
        value=await hass.async_add_executor_job(c.telemetry.pump_detail,msg["pump"],start,end,c.config["settings"]["demand_reference_f"])
        connection.send_result(msg["id"],value)
    except Exception as exc:result_error(connection,msg,exc)

@websocket_api.websocket_command({vol.Required("type"):DOMAIN+"/history",vol.Optional("days",default=7):vol.All(int,vol.Range(min=1,max=90))})
@websocket_api.async_response
async def ws_history(hass,connection,msg):
    if not check_ws(connection,msg):return
    try:
        c=controller(hass);rows=await hass.async_add_executor_job(c.telemetry.history,msg["days"],250)
        connection.send_result(msg["id"],{"decisions":rows})
    except Exception as exc:result_error(connection,msg,exc)

@websocket_api.websocket_command({vol.Required("type"):DOMAIN+"/export",vol.Optional("days",default=7):vol.All(int,vol.Range(min=1,max=365)),vol.Optional("include_occupancy",default=True):bool})
@websocket_api.async_response
async def ws_export(hass,connection,msg):
    if not check_ws(connection,msg):return
    try:
        c=controller(hass)
        value=await hass.async_add_executor_job(c.telemetry.export,msg["days"],deepcopy(c.config),deepcopy(c.versions),str(hass.config.time_zone),msg["include_occupancy"])
        if len(value)>15_000_000:raise ValueError("Export exceeds 15 MB transfer limit; select fewer days")
        connection.send_result(msg["id"],{"name":"climate-manager-export.zip","base64":base64.b64encode(value).decode("ascii")})
    except Exception as exc:result_error(connection,msg,exc)

@websocket_api.websocket_command({vol.Required("type"):DOMAIN+"/restore",vol.Required("revision"):int,vol.Required("current_revision"):int})
@websocket_api.async_response
async def ws_restore(hass,connection,msg):
    if not check_ws(connection,msg):return
    try:
        c=controller(hass);old=next((v["config"] for v in reversed(c.versions) if v["config"]["revision"]==msg["revision"]),None)
        if old is None:raise ValueError("Version not found")
        old=deepcopy(old);old["operating_mode"]="monitor";old["settings"]["sensor_push_master"]=False
        await c.change_config(old,msg["current_revision"]);connection.send_result(msg["id"],current_view(c))
    except Exception as exc:result_error(connection,msg,exc)

async def async_setup(hass,config):
    hass.data.setdefault(DOMAIN,{})
    for fn in (ws_get,ws_save,ws_query,ws_control,ws_select_temperature_source,ws_rediscover,ws_sensor_overview,ws_energy_overview,ws_pump_detail,ws_history,ws_export,ws_restore):
        websocket_api.async_register_command(hass,fn)

    schemas={
        "get_heads":vol.Schema({vol.Optional("profile"):str,vol.Optional("floor"):str,vol.Optional("pump"):str,vol.Optional("enabled"):bool,vol.Optional("hvac_mode"):str}),
        "get_head":vol.Schema({vol.Required("entity_id"):str}),
        "get_heat_pump":vol.Schema({vol.Required("pump"):str}),
        "get_policy":vol.Schema({vol.Required("entity_id"):str}),
        "simulate_policy":vol.Schema({vol.Optional("entity_id"):str,vol.Optional("datetime"):str,vol.Optional("hvac_mode"):vol.In(["heat","cool","off"]),vol.Optional("home_state"):vol.In(["active","standby","hibernate"]),vol.Optional("occupied"):bool,vol.Optional("special_ids"):[str]}),
        "set_home_state":vol.Schema({vol.Required("home_state"):vol.In(["active","standby","hibernate"])}),
        "activate_special_schedule":vol.Schema({vol.Required("special_id"):str,vol.Optional("duration_minutes"):vol.All(vol.Coerce(int),vol.Range(min=0,max=525600)),vol.Optional("start"):vol.Coerce(float),vol.Optional("end"):vol.Coerce(float)}),
        "deactivate_special_schedule":vol.Schema({vol.Required("special_id"):str}),
        "set_manual_override":vol.Schema({vol.Required("entity_id"):str,vol.Required("temperature_f"):vol.Coerce(float),vol.Optional("duration_minutes"):vol.All(vol.Coerce(int),vol.Range(min=0,max=10080)),vol.Optional("next_schedule"):bool}),
        "clear_manual_override":vol.Schema({vol.Required("entity_id"):str}),
        "schedule_homecoming":vol.Schema({vol.Optional("start"):vol.Coerce(float),vol.Optional("special_id"):str,vol.Optional("end"):vol.Coerce(float)}),
        "extend_special_schedule":vol.Schema({vol.Required("special_id"):str,vol.Required("duration_minutes"):vol.Coerce(int)}),
        "retry_failed_commands":vol.Schema({vol.Optional("entity_id"):str}),
    }
    def build_handler(name):
        async def handle(call):
            # Explicit user must be admin. Internally invoked automations may lack a user.
            uid=call.context.user_id
            if uid:
                u=await hass.auth.async_get_user(uid)
                if not u or not u.is_admin:raise HomeAssistantError("Administrator access required")
            try:
                c=controller(hass)
                if name in SVC_QUERIES:return query(c,name,dict(call.data))
                await control(c,name,dict(call.data))
            except (ValueError,KeyError,TypeError) as exc:raise HomeAssistantError(str(exc)) from exc
        return handle
    for name in SVC_QUERIES+SVC_CONTROLS:
        hass.services.async_register(DOMAIN,name,build_handler(name),schema=schemas.get(name,vol.Schema({})),
            supports_response=SupportsResponse.ONLY if name in SVC_QUERIES else SupportsResponse.NONE)
    return True

async def async_setup_entry(hass,entry):
    c=Controller(hass)
    hass.data[DOMAIN]["controller"]=c
    forwarded=False
    try:
        await c.start()
        await hass.config_entries.async_forward_entry_setups(entry, ["sensor"])
        forwarded=True
        if not hass.data[DOMAIN].get("static_registered"):
            await hass.http.async_register_static_paths([StaticPathConfig(ASSET_PATH,str(Path(__file__).parent/"frontend"),False)])
            hass.data[DOMAIN]["static_registered"]=True
        await panel_custom.async_register_panel(
            hass, webcomponent_name="climate-manager-panel-v051", frontend_url_path=PANEL,
            sidebar_title=c.config["sidebar_title"],sidebar_icon=c.config["sidebar_icon"],
            module_url=f"{ASSET_PATH}/panel.js?v={VERSION}",require_admin=True, config={})
    except Exception:
        if forwarded:await hass.config_entries.async_unload_platforms(entry, ["sensor"])
        await c.stop();hass.data[DOMAIN].pop("controller",None)
        _LOGGER.exception("Climate Manager failed to start");return False
    return True

async def async_unload_entry(hass,entry):
    if not await hass.config_entries.async_unload_platforms(entry, ["sensor"]):return False
    c=hass.data[DOMAIN].pop("controller",None)
    if c:
        c.payload_sync=None
        await c.stop()
    frontend.async_remove_panel(hass,PANEL)
    return True
