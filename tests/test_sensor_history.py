import unittest, sys
from pathlib import Path
from types import ModuleType
from datetime import datetime, timezone
ROOT=Path(__file__).resolve().parents[1]/"custom_components"/"climate_manager"
pkg=ModuleType("cm_sensor_hist");pkg.__path__=[str(ROOT)];sys.modules[pkg.__name__]=pkg
from cm_sensor_hist.sensor_history import SensorHistory
from cm_sensor_hist.freshness import measure, monitor_index
from types import SimpleNamespace as NS
START=1780000000
KEY=("aa:bb:cc:dd:ee:ff:00:11",1,"temperature")
def stamp(t):return datetime.fromtimestamp(t,timezone.utc)
def data(t,n,valid=True,kind="temperature"):return {"ieee":KEY[0],"endpoint":1,"measurement":kind,"received_at":stamp(t).isoformat(),"valid_report_count":n,"valid":valid}

class HistoryTests(unittest.TestCase):
    def test_actual_intervals_and_quantiles(self):
        h=SensorHistory(START)
        for i,t in enumerate([START,START+3600,START+8100,START+8700],1):h.report(data(t,i),t)
        s=h.summary(KEY,START+8700,61)
        self.assertEqual(s["observed_reports"],4)
        self.assertEqual(s["interval_count"],3)
        self.assertEqual(s["max_minutes"],75)
        self.assertEqual(s["p95_minutes"],75)
        self.assertEqual(s["median_minutes"],60)
        self.assertEqual(s["late_intervals"],1)
    def test_reset_and_missed_event_no_fake_interval(self):
        h=SensorHistory(START)
        for t,n in [(START,5),(START+5,7),(START+60,1),(START+120,2)]:
            h.report(data(t,n),t)
        self.assertEqual(h.summary(KEY,START+120,61)["interval_count"],1)
    def test_invalid_and_duplicate_event(self):
        h=SensorHistory(START)
        h.report(data(START,1),START);h.report(data(START,1),START)
        h.report(data(START+1,1,False),START+1);h.report(data(START+60,2),START+60)
        s=h.summary(KEY,START+60,61)
        self.assertEqual(s["observed_reports"],2);self.assertEqual(s["invalid_reports"],1);self.assertEqual(s["interval_count"],1)
    def test_fresh_evaluation_coverage(self):
        h=SensorHistory(START)
        h.sample(KEY,START,True);h.sample(KEY,START+30,True);h.sample(KEY,START+60,False)
        s=h.summary(KEY,START+60,61)
        self.assertAlmostEqual(s["fresh_pct"],200/3)
        self.assertEqual(s["sample_count"],3)
        self.assertIsNone(h.summary(KEY,START+86461,61)["fresh_pct"])
    def test_no_backfill(self):
        h=SensorHistory(START)
        h.report(data(START-300,2),START)
        self.assertEqual(h.summary(KEY,START,61)["observed_reports"],0)
    def test_unassigned_monitor_in_index(self):
        e=NS(entity_id="sensor.monitor",platform="zigbee_sensor_monitor",unique_id=KEY[0]+"-1-temperature-reported",domain="sensor")
        idx=monitor_index([e],lambda _:None)
        self.assertIn(("sensor.monitor","temperature"),idx)
        self.assertIsNone(idx[("sensor.monitor","temperature")][0]["source"])
    def test_hard_cutoff_even_before_monitor_refresh(self):
        e=NS(entity_id="sensor.monitor",platform="zigbee_sensor_monitor",unique_id=KEY[0]+"-1-temperature-reported",domain="sensor")
        s=NS(state="68",attributes={"source_entity_id":"sensor.physical","last_valid_report":stamp(START).isoformat(),"report_payload":f"{START}.000000,1,20.00","freshness_timeout_seconds":4500})
        state=lambda _:s
        idx=monitor_index([e],state)
        self.assertEqual(measure("sensor.monitor","temperature",state,idx,START+4499,120)["value"],68)
        m=measure("sensor.monitor","temperature",state,idx,START+4500,120)
        self.assertEqual(m["status"],"stale");self.assertEqual(m["payload"],"invalid")
        self.assertEqual(m["freshness_limit_minutes"],75)
