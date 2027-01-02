import sys, unittest
from types import ModuleType,SimpleNamespace as N
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]/"custom_components"/"climate_manager"
pkg=ModuleType("cm_migration_test");pkg.__path__=[str(ROOT)];sys.modules[pkg.__name__]=pkg
from cm_migration_test.esphome_links import resolve_node,action_for,select_candidates,action_resolution
from cm_migration_test.legacy_mapping import alias_id,alias_unique_id,claim_status,legacy_value,migration_preview
from cm_migration_test.policy import default_config,validate_config
from cm_migration_test.relay import delivery_plan
def head(**kw):
    return {"id":"guest","name":"Guest","entity_id":"climate.guest_bedroom_ac_climate","enabled":False,"profile":"guest_bedroom",**kw}
def state(value,**attrs):return N(state=value,attributes=attrs)
def entity(**kw):return N(**{"platform":"esphome","device_id":"d1","config_entry_id":"c1","domain":"climate","entity_id":"climate.renamed","disabled_by":None,**kw})
class Registry:
    def __init__(self,*es):self.entities={e.entity_id:e for e in es}
    def async_get(self,e):return self.entities.get(e)
    def async_get_entity_id(self,domain,platform,uid):
        return next((e.entity_id for e in self.entities.values() if e.domain==domain and e.platform==platform and e.unique_id==uid),None)
class DeviceTests(unittest.TestCase):
    def test_renamed_entity_node_identity(self):
        e=entity();entry=N(domain="esphome",entry_id="c1",runtime_data=N(device_info=N(name="guest-bedroom-ac")))
        self.assertEqual(resolve_node(e,entry),"guest_bedroom_ac")
        self.assertIsNone(resolve_node(e,N(domain="esphome",entry_id="c2")))
        self.assertIsNone(resolve_node(entity(platform="template"),entry))
        self.assertIsNone(resolve_node(e,N(domain="esphome",entry_id="c1")))
    def test_action_resolution(self):
        node="guest_bedroom_ac";expected=action_for(node,"temperature");link={"expected":{"temperature":expected}}
        self.assertEqual(action_resolution(head(temperature_push_action="auto"),"temperature",link),(expected,True,None))
        self.assertEqual(action_resolution(head(temperature_push_action=""),"temperature",link)[2],"action_not_configured")
        self.assertEqual(action_resolution(head(temperature_push_action="esphome.other_report_temperature"),"temperature",link)[2],"action_wrong_device")
        self.assertEqual(action_resolution(head(temperature_push_action="auto"),"temperature",{})[2],"device_unverified")
        self.assertEqual(action_resolution(head(temperature_push_action="auto"),"temperature",{**link,"shared_node":True})[2],"ambiguous_device")
    def test_selector_strict_device_matching(self):
        correct=entity(domain="select",entity_id="select.guest",original_name="Temperature Source")
        others=[entity(domain="select",entity_id="select.other_temperature_source",device_id="d2",original_name="Temperature Source"),
                entity(domain="select",entity_id="select.wrong_entry",config_entry_id="c2",original_name="Temperature Source"),
                entity(domain="select",entity_id="select.disabled",disabled_by="user",original_name="Temperature Source")]
        s=state("Internal",options=["Internal","API-based Room Temperature"])
        self.assertEqual([x["entity_id"] for x in select_candidates(entity(),[correct,*others],lambda _:s)],["select.guest"])
    def test_relay_wrong_owner_fails_closed(self):
        h=head(sensor_push_enabled=True,temperature_push_action="esphome.other_report_temperature")
        c=default_config();c["heads"]=[h];c["settings"]["sensor_push_master"]=True
        measurement={"freshness_limit_minutes":75,"basis":"zigbee_report","status":"fresh","age_minutes":1,"value":68,"payload":"x"}
        res=action_resolution(h,"temperature",{"expected":{"temperature":"esphome.guest_report_temperature"}})
        self.assertEqual(delivery_plan(c,h,"temperature",measurement,True,res)["status"],"action_wrong_device")
class MappingTests(unittest.TestCase):
    def test_preview_and_conflicts(self):
        h=head();eid=alias_id(h,"temperature")
        old=N(entity_id=eid,platform="climate_sensor_mapping",domain="sensor",unique_id="old")
        orphan=N(entity_id="sensor.other_remote_temperature",platform="climate_sensor_mapping",domain="sensor",unique_id="other")
        states={eid:state("70",source_entity_id="sensor.physical"),orphan.entity_id:state("70",source_entity_id="sensor.other")}
        r=Registry(old,orphan)
        preview=migration_preview([h],r,states.get,"climate_manager")
        m=preview["heads"]["guest"]["temperature"]
        self.assertEqual(m["legacy_source"],"sensor.physical")
        self.assertEqual(m["claim"],"conflict")
        self.assertEqual(len(preview["unmatched"]),1)
        self.assertEqual(claim_status(h,"temperature",Registry(),states.get,"climate_manager"),"conflict")
        self.assertEqual(claim_status(h,"temperature",Registry(),lambda _:None,"climate_manager"),"ready")
        own=N(entity_id=eid,platform="climate_manager",domain="sensor",unique_id=alias_unique_id(h,"temperature"))
        self.assertEqual(claim_status(h,"temperature",Registry(own),states.get,"climate_manager"),"owned")
        own.entity_id=eid+"_2"
        self.assertEqual(claim_status(h,"temperature",Registry(own),lambda _:None,"climate_manager"),"wrong_entity_id")
    def test_numeric_alias_units(self):
        self.assertAlmostEqual(legacy_value("temperature",state("68",unit_of_measurement="°F")),20)
        self.assertAlmostEqual(legacy_value("temperature",state("20",unit_of_measurement="°C")),20)
        self.assertEqual(legacy_value("humidity",state("42",unit_of_measurement="%")),42)
        self.assertIsNone(legacy_value("humidity",state("unknown",unit_of_measurement="%")))
        self.assertIsNone(legacy_value("temperature",state("20",unit_of_measurement="%")))
    def test_opt_in_and_cycles(self):
        c=default_config();h=head();c["heads"]=[h];validate_config(c)
        self.assertFalse(h["legacy_aliases"])
        self.assertEqual(h["temperature_push_action"],"auto")
        h["legacy_aliases"]=True
        with self.assertRaises(ValueError):validate_config(c)
        h["temperature_entity"]="sensor.physical";validate_config(c)
        h["temperature_entity"]=alias_id(h,"temperature")
        with self.assertRaises(ValueError):validate_config(c)
