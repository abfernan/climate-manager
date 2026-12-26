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
const p=new Panel(); p.render=()=>{}; p.loadEnergy=()=>{};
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
