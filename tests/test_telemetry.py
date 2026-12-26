import importlib.util,json,io,zipfile,sqlite3,tempfile,time,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]/"custom_components"/"climate_manager"
spec=importlib.util.spec_from_file_location("cm_telemetry",ROOT/"telemetry.py")
t=importlib.util.module_from_spec(spec);spec.loader.exec_module(t)
class TelemetryTests(unittest.TestCase):
    def setUp(self):
        self.dir=tempfile.TemporaryDirectory()
        self.db=t.Telemetry(Path(self.dir.name)/"db.sqlite")
        self.settings={"retention_5m_days":90,"retention_hourly_days":730,"retention_events_days":90,"storage_limit_mb":100}
        self.now=int(time.time())//300*300
    def tearDown(self):self.dir.cleanup()
    def sample(self,ts,energy):return self.db.append(ts,1,[("pump","a",{"energy_kwh":energy,"power_w":1000})],[],[],self.settings)
    def vals(self):
        with sqlite3.connect(self.db.path) as db:return [json.loads(r[0]) for r in db.execute("SELECT data FROM samples ORDER BY ts")]
    def test_delta(self):
        self.sample(self.now-300,100);self.sample(self.now,100.12)
        self.assertIsNone(self.vals()[0]["interval_kwh"]);self.assertAlmostEqual(self.vals()[1]["interval_kwh"],.12)
    def test_reset_and_gap(self):
        self.sample(self.now-900,100);self.sample(self.now-300,101);self.sample(self.now,0)
        self.assertTrue(all(x["interval_kwh"] is None for x in self.vals()))
    def test_duplicate(self):
        self.sample(self.now,100);self.sample(self.now,100)
        self.assertEqual(len(self.vals()),1)
        with sqlite3.connect(self.db.path) as db:
            agg=json.loads(db.execute("SELECT data FROM hourly").fetchone()[0])
        self.assertEqual(agg["sample_count"],1)
    def test_energy_overview_does_not_fill_gaps(self):
        self.sample(self.now-300,100);self.sample(self.now,100.12)
        r=self.db.energy_overview(["a"],self.now-600,self.now)
        self.assertEqual([p["power_w"] for p in r["points"]],[None,1000,1000])
        self.assertAlmostEqual(r["energy_kwh"],.12);self.assertEqual(r["known_intervals"],1)
        self.assertTrue(all(p["power_w"] is None for p in self.db.energy_overview(["a","b"],self.now-600,self.now)["points"]))
    def test_energy_overview_per_pump(self):
        start=self.now-900
        def sample(ts,values):
            self.db.append(ts,1,[("pump",p,{"energy_kwh":v,"power_w":500}) for p,v in values.items()],[],[],self.settings)
        sample(start-300,{"a":10,"b":50,"ignored":20})
        sample(start,{"a":11,"b":51,"ignored":21})
        sample(start+300,{"a":11.25,"b":51,"ignored":22})
        sample(start+600,{"a":11.5,"ignored":23})
        sample(start+900,{"a":12,"b":52,"ignored":24})
        r=self.db.energy_overview(["a","b","c"],start,self.now)
        self.assertEqual({k:r["per_pump"]["a"][k] for k in ("energy_kwh","known_intervals","expected_intervals")},{"energy_kwh":1.0,"known_intervals":3,"expected_intervals":3})
        # A valid zero delta is different from a missing or reset reading.
        self.assertEqual({k:r["per_pump"]["b"][k] for k in ("energy_kwh","known_intervals","expected_intervals")},{"energy_kwh":0.0,"known_intervals":1,"expected_intervals":3})
        self.assertEqual({k:r["per_pump"]["c"][k] for k in ("energy_kwh","known_intervals","expected_intervals")},{"energy_kwh":None,"known_intervals":0,"expected_intervals":3})
        self.assertEqual(r["energy_kwh"],1.0)
        self.assertEqual(r["known_intervals"],4)
        self.assertEqual(r["expected_intervals"],9)
        self.assertNotIn("ignored",r["per_pump"])
        self.assertEqual(self.db.energy_overview([],start,self.now)["per_pump"],{})
    def test_energy_overview_at_midnight(self):
        self.sample(self.now-300,100);self.sample(self.now,102)
        r=self.db.energy_overview(["a"],self.now,self.now)
        self.assertEqual({k:r["per_pump"]["a"][k] for k in ("energy_kwh","known_intervals","expected_intervals")},{"energy_kwh":None,"known_intervals":0,"expected_intervals":0})
        self.assertIsNone(r["energy_kwh"])
    def activity_sample(self,ts,energy,modes,events=(),revision=1,expected=None,meter="sensor.meter",outdoor=40):
        pump={"energy_kwh":energy,"power_w":1000,"outdoor_f":outdoor,"sampled_at":ts+5,"energy_entity":meter}
        if expected is not None:pump["head_ids"]=expected
        rows=[("pump","a",pump)]
        for ident,mode,action in modes:
            rows.append(("head",ident,{"pump":"a","entity_id":"climate."+ident,"mode":mode,"hvac_action":action,"sampled_at":ts+5}))
        self.db.append(ts,revision,rows,list(events),[],self.settings)
    def test_activity_classes(self):
        off=("off","off");idle=("heat","idle");active=("heat","heating")
        modes=[("one",*idle),("two",*idle)]
        start=self.now-1800
        # All idle twice -> 100 W; transition to mixed idle/off, then all off.
        states=[modes,modes,[("one",*idle),("two",*off)],[("one",*idle),("two",*off)],[("one",*off),("two",*off)],[("one",*off),("two",*off)],[("one",*active),("two",*off)]]
        for i,heads in enumerate(states):self.activity_sample(start+300*i,10+i/120,heads,expected=["one","two"])
        r=self.db.energy_overview(["a"],start,self.now)["per_pump"]["a"]
        a=r["activity"]
        self.assertEqual(a["idle"]["intervals"],1);self.assertEqual(a["off"]["intervals"],1)
        self.assertEqual(a["idle_off"]["intervals"],1);self.assertEqual(a["mixed"]["intervals"],3)
        self.assertAlmostEqual(a["idle"]["avg_power_w"],100,places=1)
        self.assertEqual(len(r["idle_points"]),3)
        self.assertAlmostEqual(sum(v["energy_kwh"] or 0 for v in a.values()),r["energy_kwh"],places=5)
        self.assertAlmostEqual(r["idle_percent"],100/6,places=2)
    def test_active_and_transient_idle(self):
        start=self.now-900
        idle=[("one","heat","idle")];active=[("one","heat","heating")]
        self.activity_sample(start,1,idle)
        self.activity_sample(start+300,1.1,idle,[(start+90,"climate.one",{"state":"heat","hvac_action":"heating"}),(start+180,"climate.one",{"state":"heat","hvac_action":"idle"})])
        self.activity_sample(start+600,1.2,active)
        self.activity_sample(start+900,1.3,active)
        a=self.db.energy_overview(["a"],start,self.now)["per_pump"]["a"]["activity"]
        self.assertEqual(a["mixed"]["intervals"],2)
        self.assertEqual(a["active"]["intervals"],1)
        self.assertIsNone(a["idle"]["energy_kwh"])
    def test_unknown_head_and_membership(self):
        start=self.now-600
        self.activity_sample(start,10,[("one","heat","idle")],expected=["one","two"])
        self.activity_sample(start+300,10.1,[("one","heat","idle")],expected=["one","two"])
        self.activity_sample(start+600,10.2,[("one","heat","idle"),("two","heat","idle")],expected=["one","two"])
        r=self.db.energy_overview(["a"],start,self.now)["per_pump"]["a"]
        self.assertEqual(r["activity"]["unknown"]["intervals"],2)
        self.assertIsNone(r["idle_percent"])
    def test_meter_switch_no_delta(self):
        start=self.now-300
        self.activity_sample(start,100,[("one","heat","idle")],meter="sensor.old")
        self.activity_sample(self.now,1000,[("one","heat","idle")],meter="sensor.new")
        self.assertIsNone(self.db.energy_overview(["a"],start,self.now)["energy_kwh"])
    def test_legacy_history_and_unknown_state(self):
        start=self.now-600
        self.activity_sample(start,10,[("one","heat","idle")])
        self.activity_sample(start+300,10,[("one","heat","idle")],events=[(start+60,"climate.one",{"state":"heat","hvac_action":"idle","temperature":70})])
        self.activity_sample(start+600,10.1,[("one","heat",None)])
        a=self.db.energy_overview(["a"],start,self.now)["per_pump"]["a"]["activity"]
        self.assertEqual(a["idle"]["energy_kwh"],0.0)
        self.assertEqual(a["idle"]["intervals"],1)
        self.assertEqual(a["mixed"]["intervals"],1)
    def test_export(self):
        self.sample(self.now,100)
        self.db.append(self.now,1,[],[(self.now,"binary_sensor.presence",{"state":"on","device_class":"presence"})],[],self.settings)
        out=self.db.export(1,{"schema":1,"occupancy":True},[],"UTC",False)
        with zipfile.ZipFile(io.BytesIO(out)) as z:
            self.assertIn("samples.csv",z.namelist());self.assertNotIn(b"binary_sensor.presence",z.read("transitions.csv"))
            self.assertNotIn(b"occupancy",z.read("configuration.json"))
if __name__=="__main__":unittest.main()
