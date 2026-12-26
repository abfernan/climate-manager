import importlib.util
from pathlib import Path
from datetime import datetime, timezone
from copy import deepcopy
from zoneinfo import ZoneInfo
import unittest

ROOT=Path(__file__).resolve().parents[1]/"custom_components"/"climate_manager"
spec=importlib.util.spec_from_file_location("cm_policy",ROOT/"policy.py")
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)

class PolicyTests(unittest.TestCase):
    def setUp(self):
        self.c=p.default_config()
        self.h={"id":"h","name":"Head","profile":"guest_bedroom","entity_id":"climate.test","enabled":True,"pump":"","overrides":{}}
        self.c["heads"].append(self.h)
        self.dt=datetime(2026,12,25,10,tzinfo=timezone.utc)
        self.active={"guests_staying":{"start":self.dt.timestamp()-1,"end":None}}
    def test_defaults(self):p.validate_config(self.c)
    def test_midnight(self):self.assertEqual(p.period_for(self.c,self.dt.replace(hour=1))["id"],"sleep")
    def test_boundaries(self):
        self.assertEqual(p.period_for(self.c,self.dt.replace(hour=6))["id"],"wakeup")
        self.assertEqual(p.next_boundary(self.c,self.dt),self.dt.replace(hour=17).timestamp())
    def test_dst(self):
        dt=datetime(2026,3,8,1,59,tzinfo=ZoneInfo("America/Los_Angeles"))
        self.assertEqual(p.next_boundary(self.c,dt),dt.replace(hour=6,minute=0).timestamp())
    def decide(self,state="active",occupied=False,active=None,override=None,mode="heat"):
        return p.resolve(self.c,self.h,mode,state,self.dt,occupied,active or {},override)
    def test_off(self):self.assertIsNone(self.decide(mode="off")["desired_f"])
    def test_unknown_state(self):self.assertIsNone(self.decide(state=None)["desired_f"])
    def test_disabled(self):self.h["enabled"]=False;self.assertIsNone(self.decide()["desired_f"])
    def test_occupancy(self):self.assertEqual(self.decide(occupied=True)["source"],"occupancy")
    def test_unknown_occupancy(self):self.assertEqual(self.decide(occupied=None)["source"],"schedule")
    def test_special_beats_occupancy(self):self.assertEqual(self.decide(occupied=True,active=self.active)["source"],"special")
    def test_special_suppressed(self):self.assertEqual(self.decide(state="hibernate",active=self.active)["source"],"home_state")
    def test_adu_away_exception(self):
        self.h["profile"]="adu"
        a={"adu_occupied":{"start":self.dt.timestamp()-1,"end":None}}
        self.assertEqual(self.decide(state="hibernate",active=a)["source"],"special")
    def test_expired_event(self):
        self.active["guests_staying"]["end"]=self.dt.timestamp()-1
        self.assertEqual(self.decide(active=self.active)["source"],"schedule")
    def test_override(self):
        override={"mode":"heat","target_f":73,"expires":None}
        self.assertEqual(self.decide(active=self.active,override=override)["desired_f"],73)
        self.assertNotEqual(self.decide(state="standby",override=override)["source"],"manual")
    def test_priority(self):
        s=deepcopy(self.c["specials"][0]);s["id"]="other";s["priority"]=90;self.c["specials"].append(s)
        self.active["other"]={"start":0,"end":None}
        self.assertEqual(self.decide(active=self.active)["special_id"],"other")
    def test_duplicate_head(self):
        h=deepcopy(self.h);h["id"]="other";self.c["heads"].append(h)
        with self.assertRaises(ValueError):p.validate_config(self.c)
    def test_invalid_period(self):
        self.c["periods"][0]["start"]="25:00"
        with self.assertRaises(ValueError):p.validate_config(self.c)
    def test_deleted_profile_reference(self):
        self.c["profiles"]=[x for x in self.c["profiles"] if x["id"]!="guest_bedroom"]
        with self.assertRaises(ValueError):p.validate_config(self.c)
    def test_ramp_heat(self):
        r=p.ramp_plan("heat",72,64,64,100,p.SETTINGS)
        self.assertEqual(r["next_f"],66);self.assertTrue(r["ramping"])
        wait=p.ramp_plan("heat",72,66,65,150,p.SETTINGS,r)
        self.assertIsNone(wait["next_f"])
        nextstep=p.ramp_plan("heat",72,66,65,2000,p.SETTINGS,r)
        self.assertEqual(nextstep["next_f"],68)
    def test_cool_ramp(self):self.assertEqual(p.ramp_plan("cool",72,80,80,100,p.SETTINGS)["next_f"],78)
    def test_reductions_immediate(self):
        self.assertEqual(p.ramp_plan("heat",65,72,None,100,p.SETTINGS)["next_f"],65)
        self.assertEqual(p.ramp_plan("cool",80,72,None,100,p.SETTINGS)["next_f"],80)
    def test_stale_large_increase(self):
        r=p.ramp_plan("heat",72,64,None,100,p.SETTINGS)
        self.assertTrue(r["ramping"]);self.assertIsNone(r["next_f"])
    def test_units(self):
        self.assertAlmostEqual(p.to_f(20,"°C"),68)
        self.assertIsNone(p.to_f(20,None))
        self.assertEqual(p.equipment_target(60,"°F",61,88,0.5),61)
        self.assertEqual(p.equipment_target(72,"°C",16,31,.5),22)
        self.assertIsNone(p.equipment_target(72,"°F",None,88,1))
    def test_invalid_inputs(self):
        for v in (float("nan"),float("inf"),False,999):
            with self.assertRaises(ValueError):p.assert_temp(v)
if __name__=="__main__":unittest.main()
