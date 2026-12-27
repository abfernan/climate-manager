import importlib.util
import sys
from pathlib import Path
from types import SimpleNamespace as NS, ModuleType
from datetime import datetime, timezone
import unittest

ROOT=Path(__file__).resolve().parents[1]/"custom_components"/"climate_manager"
pkg=ModuleType("cm_fresh_test");pkg.__path__=[str(ROOT)];sys.modules[pkg.__name__]=pkg
from cm_fresh_test.freshness import monitor_index,measure,activity,diagnosis
from cm_fresh_test.policy import default_config,validate_config
NOW=1780000000
IEEE="aa:bb:cc:dd:ee:ff:00:11"
T="sensor.physical_temp";H="sensor.physical_hum";M="sensor.renamed_monitor";U="sensor.renamed_hum";A="sensor.activity";L="sensor.last_temp"
def dt(stamp):return datetime.fromtimestamp(stamp,timezone.utc)
def e(eid,platform,uid):return NS(entity_id=eid,platform=platform,unique_id=uid,domain="sensor")
def state(value,attrs=None,stamp=NOW):
    return NS(state=str(value),attributes=attrs or {},last_reported=dt(stamp),last_updated=dt(stamp))
def report(source,value,stamp,count,display="68.0"):
    return state(display,{"source_entity_id":source,"last_valid_report":dt(stamp).isoformat(),"report_payload":f"{stamp:.6f},{count},{value:.2f}","freshness_timeout_seconds":5400})

class FreshnessTests(unittest.TestCase):
    def setUp(self):
        self.entries=[e(T,"zha",IEEE+"-1-1026"),e(H,"zha",IEEE+"-1-1029"),e(M,"zigbee_sensor_monitor",IEEE+"-1-temperature-reported"),e(U,"zigbee_sensor_monitor",IEEE+"-1-humidity-reported"),e(A,"zigbee_sensor_monitor",IEEE+"-last_seen"),e(L,"zigbee_sensor_monitor",IEEE+"-1-temperature-last_report")]
        self.states={T:state(68,{"unit_of_measurement":"°F"}),H:state(50),M:report(T,20,NOW-600,2),U:report(H,50,NOW-60,3),A:state(dt(NOW-30).isoformat()),L:state(dt(NOW-600).isoformat())}
    def measurement(self,kind="temperature",stale=60,source=None):
        return measure(source or (T if kind=="temperature" else H),kind,self.states.get,monitor_index(self.entries,self.states.get),NOW,stale)
    def test_renamed_and_atomic(self):
        m=self.measurement()
        self.assertEqual((m["monitor_entity"],m["value"],m["age_minutes"],m["basis"]),(M,68,10,"zigbee_report"))
        self.assertEqual(self.measurement("humidity")["value"],50)
    def test_identical_reports_update_payload_not_value(self):
        before=self.measurement()
        self.states[M]=report(T,20,NOW-30,3)
        after=self.measurement()
        self.assertEqual(before["value"],after["value"])
        self.assertNotEqual(before["payload"],after["payload"])
        self.assertEqual(after["age_minutes"],0.5)
    def test_intermediate_activity_never_renews_temp(self):
        self.states[M]=report(T,20,NOW-4000,3)
        t=self.measurement()
        h=self.measurement("humidity")
        a=activity(A,self.states.get,NOW,90)
        self.assertIsNone(t["value"]);self.assertEqual(t["status"],"stale")
        self.assertEqual(t["payload"],"invalid")
        self.assertEqual(diagnosis(t,h,a,a),"temperature_missing_device_active")
    def test_overdue_but_usable(self):
        self.states[M]=report(T,20,NOW-4000,3)
        t=self.measurement(stale=90);t["overdue"]=True
        h=self.measurement("humidity");a=activity(A,self.states.get,NOW,90)
        self.assertEqual(t["value"],68);self.assertEqual(t["status"],"fresh")
        self.assertEqual(diagnosis(t,h,a,a),"temperature_missing_device_active")
    def test_monitor_unavailable_no_ha_fallback(self):
        self.states[M]=state("unavailable")
        m=self.measurement()
        self.assertIsNone(m["value"]);self.assertEqual(m["age_minutes"],10)
        self.assertEqual(m["basis"],"zigbee_report")
    def test_monitor_not_loaded_no_ha_fallback(self):
        del self.states[M]
        m=self.measurement()
        self.assertIsNone(m["value"]);self.assertEqual(m["monitor_entity"],M)
    def test_no_monitor_legacy_ha(self):
        self.entries=[x for x in self.entries if x.platform=="zha"]
        m=self.measurement()
        self.assertEqual(m["value"],68);self.assertEqual(m["basis"],"ha_state");self.assertEqual(m["payload"],"invalid")
    def test_ambiguous_attribute_association(self):
        self.entries=[x for x in self.entries if x.entity_id!=T]
        self.entries.append(e("sensor.second","zigbee_sensor_monitor",IEEE+"-2-temperature-reported"))
        self.states["sensor.second"]=report(T,21,NOW-60,5)
        self.assertEqual(self.measurement()["status"],"ambiguous")
    def test_corrupt_or_future_payload(self):
        self.states[M]=report(T,20,NOW+60,2)
        self.assertIsNone(self.measurement()["value"])
        self.states[M]=report(T,20,NOW-60,2)
        self.states[M].attributes["report_payload"]="junk"
        self.assertIsNone(self.measurement()["value"])
    def test_monitor_limit(self):
        self.states[M]=report(T,20,NOW-5500,3)
        self.states[M].state="unavailable"
        self.states[M].attributes["report_payload"]="invalid"
        self.assertEqual(self.measurement(stale=120)["status"],"stale")
    def test_select_monitor_directly(self):
        self.assertEqual(self.measurement(source=M)["source_entity"],T)
    def test_migration(self):
        cfg=default_config();cfg["settings"]["stale_minutes"]=75
        for k in ("humidity_stale_minutes","activity_stale_minutes","report_gap_warning_minutes"):del cfg["settings"][k]
        validate_config(cfg)
        self.assertEqual(cfg["settings"]["stale_minutes"],75)
        self.assertEqual(cfg["settings"]["humidity_stale_minutes"],120)
        self.assertEqual(cfg["settings"]["activity_stale_minutes"],90)
