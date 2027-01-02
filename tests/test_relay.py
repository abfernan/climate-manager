import asyncio, unittest, sys
from pathlib import Path
from types import ModuleType, SimpleNamespace
ROOT=Path(__file__).resolve().parents[1]/"custom_components"/"climate_manager"
pkg=ModuleType("cm_relay_test");pkg.__path__=[str(ROOT)];sys.modules[pkg.__name__]=pkg
from cm_relay_test.policy import default_config,validate_config
from cm_relay_test.relay import delivery_plan,due,SensorRelay

def setup():
    c=default_config()
    h={"id":"one","entity_id":"climate.one","name":"One","profile":"guest_bedroom","enabled":False,
       "sensor_push_enabled":True,"temperature_push_action":"esphome.one_report_temperature",
       "humidity_push_action":"esphome.one_report_humidity"}
    c["heads"]=[h];c["settings"]["sensor_push_master"]=True
    return c,h

def measurement(age=0,token="123,1,20.00",value=68,kind="temperature"):
    return {"basis":"zigbee_report","status":"fresh","age_minutes":age,"payload":token,
            "value":value,"freshness_limit_minutes":90,"monitor_entity":"sensor.monitor_"+kind}

class RelayPlanTests(unittest.TestCase):
    def test_default_off_and_migration(self):
        c,h=setup()
        for k in ("sensor_push_master","sensor_push_on_report","sensor_push_interval_seconds","sensor_push_freshness_minutes"):del c["settings"][k]
        h.pop("sensor_push_enabled")
        validate_config(c)
        self.assertFalse(c["settings"]["sensor_push_master"]);self.assertFalse(h["sensor_push_enabled"])
        self.assertEqual(c["settings"]["sensor_push_freshness_minutes"],75)
    def test_opt_in_monitor_only(self):
        c,h=setup()
        p=delivery_plan(c,h,"temperature",measurement(),True)
        self.assertEqual(p["status"],"ready");self.assertEqual(p["value"],20.0)
        c["operating_mode"]="paused"
        self.assertEqual(delivery_plan(c,h,"temperature",measurement(),True)["status"],"paused")
    def test_freshness_and_unavailable(self):
        c,h=setup()
        self.assertEqual(delivery_plan(c,h,"temperature",measurement(75),True)["status"],"stale")
        self.assertEqual(delivery_plan(c,h,"temperature",{**measurement(65),"freshness_limit_minutes":60},True)["status"],"stale")
        self.assertEqual(delivery_plan(c,h,"temperature",{**measurement(),"basis":"ha_state"},True)["status"],"unverified_source")
        self.assertEqual(delivery_plan(c,h,"temperature",{**measurement(),"status":"unavailable"},True)["status"],"measurement_unavailable")
        self.assertEqual(delivery_plan(c,h,"temperature",measurement(),False)["status"],"action_unavailable")
    def test_due_equal_value_and_periodic(self):
        c,h=setup();p=delivery_plan(c,h,"temperature",measurement(),True)
        rec={"success":100,"token":p["token"]}
        self.assertFalse(due(p,rec,159));self.assertTrue(due(p,rec,160))
        self.assertTrue(due({**p,"token":"124,2,20.00"},rec,101))
        self.assertFalse(due({**p,"token":"124,2,20.00"},rec,101,False))
        self.assertFalse(due(p,{"success":100,"attempt":159,"failed":True,"token":p["token"]},160))
    def test_humidity_units_and_action_validation(self):
        c,h=setup()
        self.assertEqual(delivery_plan(c,h,"humidity",measurement(value=47),True)["value"],47)
        h["temperature_push_action"]="climate.set_temperature"
        with self.assertRaises(ValueError):validate_config(c)
    def test_duplicate_action_rejected(self):
        c,h=setup()
        c["heads"].append({**h,"id":"two","entity_id":"climate.two"})
        with self.assertRaises(ValueError):validate_config(c)

class ServiceTests(unittest.IsolatedAsyncioTestCase):
    async def test_direct_numeric_delivery_and_stop(self):
        c,h=setup();calls=[]
        class Services:
            def has_service(self,domain,service):return True
            async def async_call(self,domain,service,data,blocking):
                calls.append((domain,service,data,blocking))
        class Fake:
            config=c;closed=False
            hass=SimpleNamespace(services=Services(),async_create_task=staticmethod(asyncio.create_task))
            def __init__(self):self.m=measurement()
            def find_head(self,id):return h if id==h["id"] else None
            def resolve_push(self,head,kind):return head[kind+"_push_action"],True,None
            def measurement(self,head,kind,pref,now):return self.m if kind=="temperature" else measurement(value=42,kind=kind)
        f=Fake();relay=SensorRelay(f)
        relay.kick();await asyncio.gather(*list(relay.tasks.values()))
        self.assertIn(("esphome","one_report_temperature",{"current_temperature_C":20.0},True),calls)
        self.assertIn(("esphome","one_report_humidity",{"current_humidity_pct":42},True),calls)
        relay.kick();self.assertFalse(relay.tasks)
        f.m=measurement(token="124,2,20.00")
        relay.kick();await asyncio.gather(*list(relay.tasks.values()))
        self.assertEqual(sum(x[1]=="one_report_temperature" for x in calls),2)
        f.m=measurement(age=75)
        relay.kick();self.assertEqual(relay.overview(h,"temperature")["status"],"stale")
        self.assertFalse(relay.tasks)
        await relay.stop()
