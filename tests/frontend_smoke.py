"""Optional browser regression check: python tests/frontend_smoke.py
Requires Playwright and Chromium. Synthetic HA websocket fixture; no live device access.
"""
from pathlib import Path
from copy import deepcopy
import importlib.util
import os
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]/"custom_components"/"climate_manager"
spec=importlib.util.spec_from_file_location("policy",root/"policy.py")
policy=importlib.util.module_from_spec(spec);spec.loader.exec_module(policy)
c=policy.default_config()
c["revision"]=3
c["pumps"]=[{"id":f"p{i}","name":f"Heat Pump {i}","floors":[f"Floor {i}"],"power_entity":"","energy_entity":f"sensor.energy_{i}","outdoor_entity":"","model":""} for i in range(1,4)]
inventory=[];status={}
def entity(e,name,area="",floor="",device_class=None,unit=None):
    inventory.append(dict(entity_id=e,name=name,domain=e.split(".")[0],area_id=area,area=area,floor_name=floor,device_class=device_class,unit=unit))
for i in range(1,15):
    area=f"Room {i}";floor=f"Floor {1+(i-1)//5}"
    h=dict(id=f"h{i}",name=area,entity_id=f"climate.room_{i}",profile=c["profiles"][0]["id"],pump="",floor="",area_id="",enabled=False,temperature_entity="",humidity_entity="",internal_entity="",standby_entity="",defrost_entity="",preheat_entity="",occupancy_entities=[],occupancy_approved=False,cover_entities=[],opening_entities=[],overrides={})
    c["heads"].append(h)
    entity(h["entity_id"],area,area,floor)
    entity(f"binary_sensor.room_{i}_presence",f"Presence {i}",area,floor,"occupancy")
    entity(f"cover.room_{i}_blind",f"Blind {i}",area,floor,"shade")
    status[h["id"]]=dict(room_f=67+i/10,setpoint_f=69,desired_f=72,next_f=70,ramping=i==1,hvac_action="heating" if i%3==0 else "idle",mode="heat",sensor_source="physical",runtime_status="monitor",reason="Schedule")
for i in range(1500):entity(f"sensor.example_{i}",f"Sensor {i}",device_class="temperature",unit="°F")
policy.validate_config(c)
fixture=dict(version="0.5.1",config=c,runtime={"overrides":{},"specials":{},"ramps":{}},status=status,pumps=[],inventory=inventory,home_state="active",discovery={},storage={},history=[])
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),args=["--no-sandbox"])
    page=browser.new_page(viewport={"width":1440,"height":1050})
    errors=[];page.on("pageerror",lambda err:errors.append(str(err)))
    page.set_content("<style>body{margin:0}</style><climate-manager-panel-v051></climate-manager-panel-v051>")
    page.add_script_tag(path=str(root/"frontend"/"panel.js"))
    page.evaluate("""fixture=>{
      window.server=fixture; window.saved=[]; window.delay=false;
      const copy=x=>JSON.parse(JSON.stringify(x)); 
      const view=msg=>{const r=copy(window.server);
        r.pumps=r.config.pumps.map(p=>{const heads=r.config.heads.filter(h=>h.pump===p.id).map(h=>h.id),values=heads.map(h=>r.status[h]?.room_f).filter(Number.isFinite).sort((a,b)=>a-b),n=values.length;return {...p,heads,conflict:false,observed_mode:"heat",outdoor_f:42,power_w:1000,outdoor_source:"sensor.outdoor",outdoor_source_kind:"built_in",outdoor_age_minutes:1,indoor_avg_f:n?values.reduce((a,b)=>a+b,0)/n:null,indoor_median_f:n?(values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2:null,indoor_valid_count:n,indoor_head_count:heads.length};}); 
        if(msg.inventory===false)delete r.inventory;return r;};
      window.panel=document.querySelector("climate-manager-panel-v051");
      panel.hass={callWS:async msg=>{
        if(msg.type.endsWith("/get")||msg.type.endsWith("/rediscover")){const r=view(msg);if(window.delay){window.delay=false;return new Promise(resolve=>window.releasePoll=()=>resolve(r));}return r;}
        if(msg.type.endsWith("/save")){if(msg.revision!==server.config.revision)throw Error("Revision mismatch");window.saved.push(copy(msg.config));server.config=copy(msg.config);server.config.revision++;return view(msg);}
        if(msg.type.endsWith("/energy_overview")){const t=Date.now()/1000;return {energy_kwh:2.7,known_intervals:4,expected_intervals:5,per_pump:{p1:{energy_kwh:1.25,known_intervals:2,expected_intervals:3},p2:{energy_kwh:1.45,known_intervals:2,expected_intervals:3},p3:{energy_kwh:null,known_intervals:0,expected_intervals:3}},points:[{ts:t-1200,power_w:1000},{ts:t-900,power_w:2200},{ts:t-600,power_w:null},{ts:t-300,power_w:1800},{ts:t,power_w:3000}]};}
        throw Error("Unexpected "+msg.type);
      }};
    }""",fixture)
    panel=page.locator("climate-manager-panel-v051")
    panel.get_by_role("button",name="Equipment",exact=True).wait_for()
    assert panel.get_by_text("0 / 14",exact=True).is_visible()
    # Resolve a delayed Overview poll after the Equipment form is displayed.
    page.evaluate("window.delay=true; void panel.refreshStatus()")
    page.wait_for_function("!!window.releasePoll")
    panel.get_by_role("button",name="Equipment",exact=True).click()
    panel.get_by_label("Heat pump for Room 1",exact=True).select_option("p1")
    page.evaluate("window.releasePoll()")
    page.wait_for_timeout(100)
    assert panel.get_by_label("Heat pump for Room 1",exact=True).input_value()=="p1"
    panel.get_by_label("Select Room 2",exact=True).check()
    panel.get_by_label("Select Room 3",exact=True).check()
    panel.get_by_label("Bulk heat pump",exact=True).select_option("p1")
    panel.get_by_role("button",name="Assign selected").click()
    assert "3 / 14 assigned" in panel.inner_text()
    panel.locator("summary").filter(has_text="Room 1 · Floor 1").first.click()
    panel.get_by_role("button",name="Approved presence sources",exact=True).click()
    assert panel.get_by_role("option",name="Presence 1 · binary_sensor.room_1_presence").is_visible()
    assert panel.get_by_role("option",name="Presence 2 · binary_sensor.room_2_presence").count()==0
    panel.get_by_role("option",name="Presence 1 · binary_sensor.room_1_presence").click()
    panel.get_by_role("button",name="Additional window coverings",exact=True).click()
    assert panel.get_by_role("option",name="Blind 1 · cover.room_1_blind").is_visible()
    assert panel.get_by_role("option",name="Blind 2 · cover.room_2_blind").count()==0
    panel.get_by_role("button",name="Additional window coverings",exact=True).click()
    panel.get_by_role("button",name="Save changes",exact=True).click()
    panel.get_by_text("Saved revision 4",exact=False).wait_for()
    assert page.evaluate("saved[0].heads.slice(0,3).every(h=>h.pump==='p1')")
    panel.get_by_role("button",name="Overview",exact=True).click()
    assert panel.get_by_text("3 / 14",exact=True).is_visible()
    assert panel.get_by_text("3 connected heads",exact=True).is_visible()
    panel.get_by_role("img",name="Measured total heat pump power in kW, gaps indicate missing meters").wait_for()
    pump=panel.locator(".pump-card").filter(has=page.get_by_role("heading",name="Heat Pump 1",exact=True))
    pump.get_by_text("1.25 kWh",exact=True).wait_for()
    assert pump.locator(".metric").filter(has_text="Average indoor").get_by_text("67.2 °F",exact=True).is_visible()
    assert pump.locator(".metric").filter(has_text="Median indoor").get_by_text("67.2 °F",exact=True).is_visible()
    panel.get_by_role("button",name="Settings",exact=True).click()
    # Match the control alignment in the General screenshot.
    general=panel.locator("section").filter(has=page.get_by_role("heading",name="General",exact=True))
    inputs=[general.get_by_label(label,exact=True).bounding_box() for label in ["Home State helper","Appearance","Active option","Standby option","Hibernate option"]]
    assert max(i["y"] for i in inputs)-min(i["y"] for i in inputs)<=1
    assert max(i["height"] for i in inputs)-min(i["height"] for i in inputs)<=1
    summary=panel.locator(".settings-group > summary").first
    assert summary.evaluate("e=>getComputedStyle(e).listStyleType")== "none"
    assert summary.evaluate("e=>getComputedStyle(e, '::before').width")=="7px"
    assert panel.get_by_label("Appearance",exact=True).input_value()=="ha"
    panel.get_by_label("Appearance",exact=True).select_option("dark")
    assert panel.get_attribute("appearance")=="dark"
    panel.locator("summary").filter(has_text="Weather & solar").click()
    panel.get_by_role("button",name="Environment & solar sensors",exact=True).click()
    assert panel.get_by_role("option").count()==35
    panel.get_by_label("Filter Environment & solar sensors").fill("sensor.example_1499")
    panel.get_by_role("option",name="Sensor 1499 · sensor.example_1499",exact=True).click()
    panel.get_by_role("button",name="Add",exact=True).click()
    assert panel.get_by_text("Sensor 1499 · sensor.example_1499",exact=True).is_visible()
    panel.get_by_role("button",name="Save changes",exact=True).click()
    panel.get_by_text("Saved revision 5",exact=False).wait_for()
    assert page.evaluate("saved[1].appearance==='dark' && saved[1].environment_entities.includes('sensor.example_1499')")
    # Check all panels load without JS exceptions.
    for tab in ["Profiles & Schedule","Special Schedules","Simulator","Data & History","Help"]:
        panel.get_by_role("button",name=tab,exact=True).click()
    assert not errors, errors
    browser.close()
print("Frontend smoke passed: delayed poll, 14 heads, 1500+ entities, room filters, save, theme, overview, and settings.")
