import importlib.util, sys, types, unittest, tempfile, time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]/"custom_components"/"climate_manager"
package=types.ModuleType("cm_release");package.__path__=[str(ROOT)];sys.modules[package.__name__]=package
from cm_release import policy as p, commands as c, telemetry as t

class ConfirmationTests(unittest.TestCase):
    def record(self,before=65,expected=67):
        return c.attempted(None,100,"heat",expected,expected,before,{"trigger":"initial_recovery"},72,p.SETTINGS)
    def test_requested_tolerance(self):
        self.assertEqual(p.SETTINGS["confirmation_tolerance_f"],.6)
        self.assertTrue(p.command_confirmed(66.4,67,.6))
        self.assertFalse(p.command_confirmed(66.39,67,.6))
    def test_unchanged_small_command(self):
        r=self.record(65,65.5)
        self.assertEqual(c.observe(r,101,"heat",65,p.SETTINGS)[0]["phase"],"pending")
        self.assertEqual(c.observe(r,102,"heat",65.5,p.SETTINGS)[1],"confirmed")
    def test_late_ack_after_hold(self):
        r=self.record();r={**r,"phase":"held"}
        self.assertEqual(c.observe(r,500,"heat",66.5,p.SETTINGS)[1],"confirmed")
        self.assertFalse(c.safe_to_detect_override(r,5000,100,p.SETTINGS))
    def test_bounds_and_spacing(self):
        prefs={**p.SETTINGS,"command_retry_count":1,"command_cooldown_retries":1}
        r=self.record()
        r=c.failed(r,220,prefs,"timeout");self.assertEqual(r["phase"],"retry_wait")
        self.assertEqual(c.eligible_at(r,220,100,210,prefs,6),400)
        r=c.attempted(r,400,"heat",67,67,65,{},72,prefs)
        r=c.failed(r,520,prefs,"timeout");self.assertEqual(r["phase"],"cooldown")
        r=c.attempted(r,1420,"heat",67,67,65,{},72,prefs)
        self.assertEqual(r["batch"],1)
        r=c.failed(r,1540,prefs,"timeout")
        r=c.attempted(r,1720,"heat",67,67,65,{},72,prefs)
        r=c.failed(r,1840,prefs,"timeout");self.assertEqual(r["phase"],"held")
        self.assertIsNone(c.eligible_at(r,2000,1720,1720,prefs,6))
    def test_mode_cancel(self):
        self.assertEqual(c.observe(self.record(),101,"off",65,p.SETTINGS)[1],"cancelled")
    def test_ack_with_missing_report(self):
        self.assertIsNone(c.observe(self.record(),101,"unavailable",None,p.SETTINGS)[1])
    def test_ramp_strategies(self):
        a=p.ramp_plan("heat",74,64,64,100,p.SETTINGS)
        for strategy,expected in [("time",False),("temperature",True),("either",True),("both",False)]:
            settings={**p.SETTINGS,"ramp_strategy":strategy}
            r=p.ramp_plan("heat",74,66,66,200,settings,a)
            self.assertEqual(r["next_f"] is not None,expected,strategy)
            if expected:self.assertEqual(r["trigger"],"intermediate_reached")
        self.assertEqual(p.ramp_plan("heat",74,66,64,2000,p.SETTINGS,a)["trigger"],"interval_elapsed")
        self.assertIsNone(p.ramp_plan("heat",74,66,None,2000,p.SETTINGS,a)["next_f"])
    def test_old_configuration_migration(self):
        conf=p.default_config()
        for key in ("confirmation_tolerance_f","ramp_strategy","command_retry_count"):del conf["settings"][key]
        p.validate_config(conf);self.assertEqual(conf["settings"]["confirmation_tolerance_f"],.6)

class DetailTests(unittest.TestCase):
    def test_historical_membership_and_missing_data(self):
        with tempfile.TemporaryDirectory() as d:
            db=t.Telemetry(Path(d)/"data.sqlite")
            now=int(time.time())//300*300
            h={"pump":"main","name":"Family","entity_id":"climate.family","mode":"heat","hvac_action":"heating","room_f":65,"setpoint_f":68,"rated_heat_btu_h":12000}
            for ts,energy in [(now-600,10),(now-300,10.1),(now,10.2)]:
                head={**h}
                if ts==now:head["room_f"]=None
                db.append(ts,1,[("pump","main",{"energy_kwh":energy,"head_ids":["head"],"sampled_at":ts,"power_w":1200,"outdoor_f":40}),("head","head",head)],[],[(ts,"head",{"event_type":"confirmed","pump":"main","expected_f":68,"trigger":"interval_elapsed"})],p.SETTINGS)
            detail=db.pump_detail("main",now-600,now)
            pts=detail["points"]
            self.assertEqual(pts[1]["active_count"],1)
            self.assertAlmostEqual(pts[1]["interval_w"],1200)
            self.assertEqual(pts[1]["combined_deficit_f"],3)
            self.assertEqual(pts[1]["demand_index"],75)
            self.assertIsNone(pts[2]["combined_deficit_f"])
            self.assertEqual(detail["heads"]["head"],"Family")
            self.assertEqual(len(detail["events"]),3)
            self.assertEqual(detail["events"][0]["trigger"],"interval_elapsed")
