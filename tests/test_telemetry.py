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
    def test_export(self):
        self.sample(self.now,100)
        self.db.append(self.now,1,[],[(self.now,"binary_sensor.presence",{"state":"on","device_class":"presence"})],[],self.settings)
        out=self.db.export(1,{"schema":1,"occupancy":True},[],"UTC",False)
        with zipfile.ZipFile(io.BytesIO(out)) as z:
            self.assertIn("samples.csv",z.namelist());self.assertNotIn(b"binary_sensor.presence",z.read("transitions.csv"))
            self.assertNotIn(b"occupancy",z.read("configuration.json"))
if __name__=="__main__":unittest.main()
