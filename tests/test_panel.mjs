// Standalone regression checks of real frontend data/assignment methods.
// A minimal DOM adapter tests callbacks, not visual rendering.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
class Element {
 constructor(tag="root"){this.tag=tag;this.children=[];this.dataset={};this.attributes={};this.classList={add(){}};this.value="";this.checked=false;this.disabled=false;this.isConnected=true;}
 append(...children){this.children.push(...children);}
 replaceChildren(...children){this.children=children;}
 setAttribute(k,v){this.attributes[k]=String(v);}
 addEventListener(k,fn){this["on"+k]=fn;}
 get options(){return this.children;}
 focus(){}
 querySelectorAll(){return [];}
 attachShadow(){return this.shadowRoot=new Element();}
}
let Panel;
const context=vm.createContext({HTMLElement:Element,document:{createElement:t=>new Element(t)},customElements:{get(){return null},define(_,v){Panel=v}},console,setInterval,clearInterval});
vm.runInContext(fs.readFileSync(new URL("../custom_components/climate_manager/frontend/panel.js",import.meta.url),"utf8"),context);
const p=new Panel(); delete p.value; p.render=()=>{}; p.loadEnergy=()=>{};
const head=(id,room)=>({id,name:room,entity_id:"climate."+id,pump:"",floor:"",area_id:"",profile:"pr"});
const heads=[head("one","Room 1"),head("two","Room 2")];
const config={revision:3,heads,pumps:[{id:"pump1",name:"Pump 1"}],profiles:[{id:"pr",name:"Bedroom"}],operating_mode:"monitor"};
const inventory=[{entity_id:"climate.one",area_id:"a1",floor_name:"F1",domain:"climate",name:"Unit"},
 {entity_id:"binary_sensor.a",area_id:"a1",domain:"binary_sensor",device_class:"presence",name:"A"},
 {entity_id:"binary_sensor.b",area_id:"a2",domain:"binary_sensor",device_class:"presence",name:"B"}];
const response={config,inventory};
p.accept(response,true);
let resolve;
p.ws=async(type,extra)=>{assert.equal(type,"get");assert.equal(extra.inventory,false);return new Promise(r=>resolve=r)};
const pending=p.refreshStatus();
p.changeTab("Equipment");
const draft=p.draft;
const holder=new Element();
p.assignmentTable(holder);
const controls=holder.children[0], table=holder.children[1].children[0];
const select=table.children[1].children[4].children[0];select.value="pump1";select.onchange();
assert.equal(draft.heads[0].pump,"pump1");
resolve({config:structuredClone(config)});
await pending;
assert.equal(p.draft,draft);
assert.equal(p.draft.heads[0].pump,"pump1");
// Filter to room a1, not all-home presence.
assert.equal(p.roomOpts(p.draft.heads[0],"binary_sensor",e=>e.device_class==="presence").map(o=>o.value).join(","),"binary_sensor.a");
// Bulk assignment.
const holder2=new Element();p.assignmentTable(holder2);
const row2=holder2.children[1].children[0].children[2];
const checkbox=row2.children[0].children[0];checkbox.checked=true;checkbox.onchange();
const bulk=holder2.children[0].children[2];bulk.value="pump1";bulk.onchange();
holder2.children[0].children[3].onclick();
assert.equal(p.draft.heads.every(h=>h.pump==="pump1"),true);
// Save sends snapshot, accepts committed revision and clears dirty.
p.ws=async(type,extra)=>{assert.equal(type,"save");assert.equal(extra.revision,3);assert.equal(extra.config.heads.every(h=>h.pump==="pump1"),true);return {config:{...structuredClone(extra.config),revision:4},inventory};};
await p.save();
assert.equal(p.dirty,false);assert.equal(p.draft.revision,4);
assert.equal(p.draft.heads.every(h=>h.pump==="pump1"),true);
console.log("Panel regression passed: delayed poll, per-head and bulk assignment, room-filtered choices, revision-safe save.");

// Overview uses committed metrics and updates energy tiles after asynchronous history.
// A measured zero and absent history must remain distinguishable.
p.data={...p.data,config:{...p.draft,home_options:{active:"Active",standby:"Standby",hibernate:"Hibernate"}},
  runtime:{overrides:{}},home_state:"active",status:{one:{room_f:64,setpoint_f:68},two:{room_f:72,setpoint_f:70}},
  pumps:[{id:"pump1",name:"Pump 1",heads:["one","two"],energy_entity:"sensor.meter",power_w:1200,indoor_avg_f:68,indoor_median_f:68,indoor_valid_count:2,indoor_head_count:2},
         {id:"pump2",name:"Pump 2",heads:[],energy_entity:"sensor.meter_2",indoor_avg_f:null,indoor_median_f:null,indoor_valid_count:0,indoor_head_count:0},
         {id:"pump3",name:"Pump 3",heads:[],energy_entity:"sensor.meter_3",indoor_valid_count:0,indoor_head_count:0}]};
p.draft=p.data.config;p.energy=null;
const overview=new Element();p.overview(overview);
const walk=e=>[e,...e.children.flatMap(walk)];
const metric=(card,label)=>walk(card).find(e=>e.className==="metric"&&e.children[0].textContent===label);
const cards=walk(overview).filter(e=>e.className==="pump-card");
assert.equal(cards.length,3);
assert.equal(metric(cards[0],"Average indoor").children[1].textContent,"68.0 °F");
assert.equal(metric(cards[0],"Median indoor").children[1].textContent,"68.0 °F");
assert.equal(metric(cards[0],"Indoor readings").children[1].textContent,"2 / 2");
assert.equal(metric(cards[1],"Average indoor").children[1].textContent,"—");
assert.equal(metric(cards[0],"Energy today").children[2].textContent,"Loading…");
p.energy={per_pump:{pump1:{energy_kwh:2.73,known_intervals:3,expected_intervals:4},pump2:{energy_kwh:0,known_intervals:4,expected_intervals:4},pump3:{energy_kwh:null,known_intervals:0,expected_intervals:4}}};
p.updatePumpEnergy();
assert.equal(metric(cards[0],"Energy today").children[1].textContent,"2.73 kWh");
assert.equal(metric(cards[0],"Energy today").children[2].textContent,"3 / 4 intervals · partial");
assert.equal(metric(cards[1],"Energy today").children[1].textContent,"0.00 kWh");
assert.equal(metric(cards[2],"Energy today").children[1].textContent,"—");
assert.equal(metric(cards[2],"Energy today").children[2].textContent,"No valid intervals yet");
p.energy=null;p.energyError=true;p.updatePumpEnergy();
assert.equal(metric(cards[0],"Energy today").children[1].textContent,"—");
assert.equal(metric(cards[0],"Energy today").children[2].textContent,"History unavailable");
console.log("Overview regression passed: average/median/coverage, asynchronous energy updates, zero vs missing data.");

// The diagnostic view renders measured categories, interval coverage and idle share.
p.tab="Overview";
p.analysisPeriod="today";
p.analysisBox=new Element();
p.energy={per_pump:{pump1:{energy_kwh:4.5,known_intervals:5,expected_intervals:6,idle_percent:80,
  activity:{idle:{energy_kwh:3.6,intervals:4,seconds:1200,avg_power_w:10800},active:{energy_kwh:.9,intervals:1,seconds:300,avg_power_w:10800}},
  idle_points:[]},pump2:{energy_kwh:0,known_intervals:5,expected_intervals:6,idle_percent:null,activity:{off:{energy_kwh:0,intervals:5,seconds:1500,avg_power_w:0}},idle_points:[]}}};
p.updateActivityAnalysis();
const nodes=walk(p.analysisBox);
assert(nodes.some(n=>n.textContent==="All idle kWh"));
assert(nodes.some(n=>n.textContent==="3.60"));
assert(nodes.some(n=>n.textContent==="80.0%"));
assert(nodes.some(n=>n.textContent==="5/6 intervals · partial"));
assert(nodes.some(n=>n.textContent==="Mean all-idle power"));
assert(nodes.some(n=>n.textContent==="10800 W"));
assert(nodes.some(n=>n.textContent==="No classified idle/off intervals with outdoor temperature yet."));
p.analysisPeriod="yesterday";p.analysisData=null;p.analysisError=true;
p.updateActivityAnalysis();
assert(walk(p.analysisBox).some(n=>n.textContent==="Energy history unavailable. Retry Refresh analysis."));
console.log("Activity diagnostics regression passed: measured breakdown, partial coverage, idle share and historical error state.");

// Dedicated sensor diagnostics: unassigned channels, real report status and payload aliases.
p.sensorData={since:1,now:200,warning_minutes:61,telemetry_enabled:true,monitor_options:{freshness_minutes:75,refresh_seconds:30},devices:[
 {id:"a",name:"Network Room",model:"SNZB-02D",firmware:"1",battery:92,rssi:-79,lqi:84,measurements:[
  {kind:"temperature",endpoint:1,source_entity:"sensor.network_temperature",monitor_entity:"sensor.network_monitor",basis:"zigbee_report",status:"stale",overdue:true,value:null,age_minutes:77,freshness_limit_minutes:75,activity:{age_minutes:3},statistics:{interval_count:3,max_minutes:88,fresh_pct:94,sample_count:5},heads:[{name:"Network AC",payload_entity:"sensor.network_payload",payload_status:"invalid",freshness_limit_minutes:75}]}
 ]},
 {id:"b",name:"Unassigned",model:"SNZB-02D",measurements:[{kind:"humidity",status:"fresh",basis:"zigbee_report",value:44,age_minutes:12,freshness_limit_minutes:75,heads:[],activity:{age_minutes:1}}]}
]};
const sensorView=new Element();p.sensors(sensorView);
assert.ok(walk(sensorView).find(e=>e.textContent==="Network Room"));
assert.ok(walk(sensorView).find(e=>e.textContent==="Unassigned"));
assert.ok(walk(sensorView).find(e=>e.textContent==="Head units: Not assigned"));
assert.ok(walk(sensorView).find(e=>e.textContent==="75.0 min"));
const toggleIssues=walk(sensorView).find(e=>e.type==="checkbox");toggleIssues.checked=true;toggleIssues.onchange();
assert.equal(walk(sensorView).some(e=>e.textContent==="Unassigned"),false);
console.log("Sensors tab regression passed: unassigned devices, effective limits, actual report status and attention filter.");
