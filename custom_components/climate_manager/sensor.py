"""Stable per-head timestamped report transport; never writes to HVAC equipment."""
from homeassistant.components.sensor import SensorEntity
from homeassistant.core import callback
from homeassistant.helpers import entity_registry as er
from .legacy_mapping import alias_id, alias_unique_id, claim_status, legacy_value
from .const import DOMAIN
from .policy import effective_settings

def policy_unique_id(climate_id):return f"{climate_id}-policy-status"

def payload_unique_id(climate_id,kind):
    return f"{climate_id}-{kind}-report-payload"

async def async_setup_entry(hass, entry, async_add_entities):
    c=hass.data[DOMAIN]["controller"]
    entities={}
    aliases={}
    policies={}
    @callback
    def sync():
        if c.closed:return
        new=[]
        for h in c.config["heads"]:
            if h["entity_id"] not in policies:
                policies[h["entity_id"]]=PolicyStatus(c,h["entity_id"],h["name"]);new.append(policies[h["entity_id"]])
            for kind in ("temperature","humidity"):
                key=(h["entity_id"],kind)
                if key not in entities:
                    entities[key]=Payload(c,*key,h["name"])
                    new.append(entities[key])
        for h in c.config["heads"]:
            if not h.get("legacy_aliases"):continue
            for kind in ("temperature","humidity"):
                key=(h["entity_id"],kind)
                if h.get(kind+"_entity") and key not in aliases and claim_status(h,kind,er.async_get(hass),c.state,DOMAIN) in ("ready","registered","owned"):
                    aliases[key]=LegacyAlias(c,h,kind)
                    new.append(aliases[key])
        if new:async_add_entities(new)
        for ent in (*entities.values(),*aliases.values(),*policies.values()):ent.publish()
    c.payload_sync=sync
    sync()

class Payload(SensorEntity):
    _attr_should_poll=False
    _attr_icon="mdi:clock-check-outline"

    def __init__(self,c,climate_id,kind,name):
        self.c,self.climate_id,self.kind=c,climate_id,kind
        self._attr_unique_id=payload_unique_id(climate_id,kind)
        base=climate_id.removeprefix("climate.")
        self._attr_suggested_object_id=f"climate_manager_{base}_{kind}_report_payload"
        self._attr_name=f"Climate Manager {base.replace('_',' ').title()} {kind} report payload"
        self._ready=False
        self._snapshot={}

    @property
    def native_value(self):
        return self._snapshot.get("payload","invalid")

    @property
    def extra_state_attributes(self):
        return {k:self._snapshot.get(k) for k in ("source_entity","monitor_entity","basis","last_report","status")}

    async def async_added_to_hass(self):
        await super().async_added_to_hass()
        self._ready=True
        self.refresh()

    async def async_will_remove_from_hass(self):
        self._ready=False
        await super().async_will_remove_from_hass()

    def refresh(self):
        h=self.c.find_head(self.climate_id)
        m=self.c.measurement(h,self.kind,effective_settings(self.c.config,h)) if h else {"payload":"invalid","status":"unmapped"}
        snapshot={k:m.get(k) for k in ("payload","source_entity","monitor_entity","basis","last_report","status")}
        changed=snapshot!=self._snapshot
        self._snapshot=snapshot
        return changed

    @callback
    def publish(self):
        if self.refresh() and self._ready:self.async_write_ha_state()

class LegacyAlias(SensorEntity):
    """Numeric compatibility output. It does not manufacture radio freshness."""
    _attr_should_poll=False
    _attr_state_class="measurement"

    def __init__(self,c,h,kind):
        self.c,self.climate_id,self.kind=c,h["entity_id"],kind
        self.entity_id=alias_id(h,kind)
        self._expected_id=self.entity_id
        self._attr_suggested_object_id=self.entity_id.split(".",1)[1]
        self._attr_unique_id=alias_unique_id(h,kind)
        self._attr_name=f"{h['name']} Remote {kind.title()}"
        self._attr_device_class=kind
        self._attr_native_unit_of_measurement="°C" if kind=="temperature" else "%"
        self._ready=False
        self._snapshot=(None,None)

    async def async_added_to_hass(self):
        await super().async_added_to_hass()
        self._ready=True
        self.publish()

    async def async_will_remove_from_hass(self):
        self._ready=False
        await super().async_will_remove_from_hass()

    @property
    def native_value(self):return self._snapshot[1]

    @property
    def available(self):return self._snapshot[1] is not None and self.entity_id==self._expected_id

    @property
    def extra_state_attributes(self):return {"source_entity_id":self._snapshot[0]}

    @callback
    def publish(self):
        h=self.c.find_head(self.climate_id)
        source=h.get(self.kind+"_entity") if h and h.get("legacy_aliases") else None
        value=legacy_value(self.kind,self.c.state(source)) if source and source!=self.entity_id else None
        snapshot=(source,value)
        if snapshot!=self._snapshot:
            self._snapshot=snapshot
            if self._ready:self.async_write_ha_state()


class PolicyStatus(SensorEntity):
    """Read-only status for dashboard cards and automation triggers."""
    _attr_should_poll=False
    _attr_icon="mdi:thermometer-auto"

    def __init__(self,c,climate_id,name):
        self.c,self.climate_id=c,climate_id
        self._attr_unique_id=policy_unique_id(climate_id)
        self._attr_suggested_object_id="climate_manager_"+climate_id.removeprefix("climate.")+"_policy"
        self._attr_name=f"{name} climate policy"
        self._ready=False;self._snapshot={}

    @property
    def available(self):return bool(self.c.find_head(self.climate_id))

    @property
    def native_value(self):return self._snapshot.get("runtime_status","waiting")

    @property
    def extra_state_attributes(self):return {k:v for k,v in self._snapshot.items() if k!="runtime_status"}

    async def async_added_to_hass(self):
        await super().async_added_to_hass()
        self._ready=True;self.publish()

    async def async_will_remove_from_hass(self):
        self._ready=False
        await super().async_will_remove_from_hass()

    @callback
    def publish(self):
        h=self.c.find_head(self.climate_id);s=self.c.status.get(h["id"],{}) if h else {}
        result={k:s.get(k) for k in ("runtime_status","room_f","setpoint_f","desired_f","effective_f","ramping","next_f","next_at","next_command_at","ramp_strategy","ramp_status","ramp_trigger","reason","source","hvac_action")}
        result["command_phase"]=s.get("command",{}).get("phase")
        result["override_expires"]=self.c.runtime.get("overrides",{}).get(h["id"],{}).get("expires") if h else None
        if result!=self._snapshot:
            self._snapshot=result
            if self._ready:self.async_write_ha_state()
