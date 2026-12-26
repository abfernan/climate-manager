import importlib.util
import unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]/"custom_components"/"climate_manager"
spec=importlib.util.spec_from_file_location("cm_equipment",ROOT/"equipment.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class EquipmentTests(unittest.TestCase):
    def setUp(self):
        self.h={"entity_id":"climate.room_ac_climate","id":"head","pump":"pump1","area_id":"","floor":""}
        self.config={"heads":[self.h,{"id":"other","entity_id":"climate.other_ac_climate","pump":"pump2"}],"weather_entity":"weather.home"}
        self.pump={"id":"pump1","outdoor_entity":"sensor.external_outdoor"}
        self.inv={self.h["entity_id"]:{"entity_id":self.h["entity_id"],"domain":"climate","area_id":"a","floor_name":"Upper","device_id":"d"},
            "binary_sensor.present":{"entity_id":"binary_sensor.present","domain":"binary_sensor","area_id":"a","device_class":"presence"},
            "binary_sensor.other":{"entity_id":"binary_sensor.other","domain":"binary_sensor","area_id":"b","floor_name":"Lower","device_class":"presence"},
            "cover.shade":{"entity_id":"cover.shade","domain":"cover","area_id":"a","device_class":"shade"},
            "cover.garage":{"entity_id":"cover.garage","domain":"cover","area_id":"a","device_class":"garage"},
            "sensor.outside":{"entity_id":"sensor.outside","domain":"sensor","area_id":"a","device_id":"d","name":"Outdoor temperature","unit":"°C"},
            "sensor.other_outside":{"entity_id":"sensor.other_outside","domain":"sensor","area_id":"b","device_id":"other","name":"Outdoor temperature","unit":"°C"}}
    def test_members(self):self.assertEqual(m.members(self.config,"pump1"),[self.h])
    def test_room_only(self):
        result=m.room_candidates(self.h,self.inv)
        self.assertEqual(result["occupancy_entities"],["binary_sensor.present"])
        self.assertEqual(result["cover_entities"],["cover.shade"])
    def test_room_override(self):
        self.h["area_id"]="b"
        self.assertEqual(m.room_candidates(self.h,self.inv)["occupancy_entities"],["binary_sensor.other"])
        self.assertEqual(m.effective_floor(self.h,self.inv),"Lower")
    def test_floor_inherited(self):
        self.assertEqual(m.effective_floor(self.h,self.inv),"Upper")
        self.h["floor"]="Basement";self.assertEqual(m.effective_floor(self.h,self.inv),"Basement")
    def test_outdoor_order(self):
        c=list(m.outdoor_candidates(self.config,self.pump,self.inv))
        self.assertEqual(c,[("sensor.external_outdoor","configured"),("sensor.room_ac_outdoor_temperature","built_in"),("sensor.outside","built_in"),("weather.home","weather")])
    def test_outdoor_fallback(self):
        c=list(m.outdoor_candidates(self.config,self.pump,self.inv))
        r=m.select_outdoor(c,lambda e,k:(41,2) if e=="sensor.outside" else (None,130))
        self.assertEqual(r["outdoor_f"],41);self.assertEqual(r["outdoor_source_kind"],"built_in")
        r=m.select_outdoor(c,lambda e,k:(38,7) if k=="weather" else (None,None))
        self.assertEqual(r["outdoor_source_kind"],"weather")
        self.assertIsNone(m.select_outdoor(c,lambda e,k:(None,None))["outdoor_f"])

    def test_indoor_statistics_even(self):
        r=m.indoor_statistics([64,68,70,76])
        self.assertEqual(r,{"indoor_avg_f":69.5,"indoor_median_f":69.0,"indoor_valid_count":4,"indoor_head_count":4})
    def test_indoor_statistics_missing_and_odd(self):
        r=m.indoor_statistics([65,None,72,81,float("nan"),True,float("inf")])
        self.assertAlmostEqual(r["indoor_avg_f"],218/3)
        self.assertEqual(r["indoor_median_f"],72)
        self.assertEqual(r["indoor_valid_count"],3)
        self.assertEqual(r["indoor_head_count"],7)
    def test_indoor_statistics_empty(self):
        for readings in ([],[None,None]):
            r=m.indoor_statistics(readings)
            self.assertIsNone(r["indoor_avg_f"]);self.assertIsNone(r["indoor_median_f"])
            self.assertEqual(r["indoor_valid_count"],0)
            self.assertEqual(r["indoor_head_count"],len(readings))
