"""Stable per-head timestamped report transport; never writes to HVAC equipment."""
from homeassistant.components.sensor import SensorEntity
from homeassistant.core import callback
from .const import DOMAIN
from .policy import effective_settings

def payload_unique_id(climate_id,kind):
    return f"{climate_id}-{kind}-report-payload"

async def async_setup_entry(hass, entry, async_add_entities):
    c=hass.data[DOMAIN]["controller"]
    entities={}
    @callback
    def sync():
        if c.closed:return
        new=[]
        for h in c.config["heads"]:
            for kind in ("temperature","humidity"):
                key=(h["entity_id"],kind)
                if key not in entities:
                    entities[key]=Payload(c,*key,h["name"])
                    new.append(entities[key])
        if new:async_add_entities(new)
        for ent in entities.values():ent.publish()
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
