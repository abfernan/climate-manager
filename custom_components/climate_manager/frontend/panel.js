/* Climate Manager — original local admin panel. No third-party assets or network requests. */
const D = "climate_manager/";
const clone = x => JSON.parse(JSON.stringify(x));
const node = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text !== undefined && text !== null) n.textContent = String(text);
  if(cls)n.className=cls;
  return n;
};
const id = prefix => prefix+"_"+(globalThis.crypto?.randomUUID?.() || (Date.now().toString(16)+Math.random().toString(16).slice(2))).replaceAll("-","").slice(-12);
const when = n=>n ? new Date(n*1000).toLocaleString() : "Indefinite";
const titleCase = s=>s.replaceAll("_"," ").replace(/\b\w/g,x=>x.toUpperCase());
const SETTINGS = {
  evaluation_seconds:["Evaluation interval (seconds)","Checks policies, occupancy, expiry and sensor freshness. Actual timer resolution is 15 seconds."],
  startup_grace_seconds:["Startup/configuration grace (seconds)","No HVAC writes during the grace period after restart or configuration save."],
  command_spacing_seconds:["Group command spacing (seconds)","Minimum time between writes; at most one head receives a command per evaluation."],
  manual_detection:["Detect manual setpoint changes","Changes separated from recent controller commands can become temporary overrides. Detection is conservative and not perfect."],
  manual_duration_minutes:["Manual override duration (minutes)","0 means until cancelled. Overrides are effective only in Active."],
  manual_next_schedule:["End at next schedule boundary","The earlier of duration and next local schedule boundary wins."],
  manual_cancel_on_away:["Cancel overrides on Standby/Hibernate","Otherwise overrides are suppressed while away."],
  manual_reset_expiry:["Reset duration on subsequent manual change","When disabled, another detected manual change retains the existing expiry. An explicit override always sets a new expiry."],
  ramp_enabled:["Gradual recovery","Increase heating or cooling demand gradually. Demand reductions apply immediately."],
  ramp_threshold_f:["Ramp threshold (°F)","Large increases above this threshold are eligible for gradual recovery."],
  ramp_step_f:["Ramp step (°F)","Nominal setpoint increment from the measured room temperature/current setpoint."],
  ramp_interval_minutes:["Recovery interval (minutes)","Minimum delay before another recovery step. No catch-up after downtime."],
  ramp_max_minutes:["Maximum recovery (minutes)","With a trustworthy temperature, final setpoint may be applied after this time. Missing temperatures pause large recovery steps."],
  ramp_allow_internal:["Allow internal sensor fallback","Only use climate current_temperature when the configured internal-sensor flag is ON and the reading is fresh."],
  ramp_on_schedule:["Ramp schedule changes","Gradual transitions for ordinary schedule decisions."],
  ramp_on_occupancy:["Ramp occupancy changes","Gradual transitions for occupancy comfort."],
  ramp_on_special:["Ramp Special Schedules","Gradual transitions for temporary schedules."],
  ramp_on_home_state:["Ramp away-state changes","Gradual transitions for Standby or Hibernate decisions."],
  stale_minutes:["Temperature freshness (minutes)","Checks last report of the physical source, not the mapped alias heartbeat."],
  occupancy_grace_minutes:["Vacancy delay (minutes)","Retain occupied state after approved sensors report OFF; unknown sensors remain unknown."],
  telemetry_enabled:["Collect telemetry","Collection continues in Monitor Only and Paused. Disable to suspend new analytics writes."],
  occupancy_telemetry:["Occupancy telemetry","Include occupancy observations and classified presence transitions."],
  weather_telemetry:["Weather/environment telemetry","Collect selected weather, outdoor conditions, sun and environment entities."],
  cover_telemetry:["Window coverings telemetry","Record coverings and openings associated with configured areas."],
  meter_stale_minutes:["Energy meter freshness (minutes)","Treat older meter readings as missing, rather than assuming unchanged usage."],
  energy_telemetry:["Energy telemetry","Read selected SPAN power and energy measurements, never circuit switches."],
  erv_telemetry:["ERV telemetry","Read selected ventilation entities; no ERV control."],
  retention_5m_days:["Five-minute retention (days)","Purge old samples. Hourly and daily rollups are maintained separately."],
  retention_hourly_days:["Hourly retention (days)","Retain UTC hourly numeric summaries."],
  retention_events_days:["Decision and transition retention (days)","Prune old recorded decisions and transitions."],
  storage_limit_mb:["Database soft limit (MB)","Stop telemetry growth when database/WAL reaches this limit; does not stop climate management."],
  discovery_hours:["Rediscovery interval (hours)","Refresh area-based sensor suggestions periodically or on demand."],
  notification_enabled:["External notifications (later release)","Reserved; pilot displays diagnostic status but does not send notifications."],
  adaptive_recovery_enabled:["Adaptive recovery (later release)","Reserved; requires historical model validation."],
  demand_management_enabled:["Power demand management (later release)","Reserved; no active power limitation in this release."],
};
class ClimateManagerPanel extends HTMLElement {
  constructor(){super();this.attachShadow({mode:"open"});this.tab="Overview";this.data=null;this.draft=null;this.dirty=false;this.busy=false;this.error="";this.notice="";this.history=[];}
  set hass(h){this._hass=h;if(this.isConnected&&!this.data&&!this.busy)this.load();}
  set narrow(v){this._narrow=v;}
  set panel(v){this._panel=v;}
  connectedCallback(){this.render();if(this._hass&&!this.data)this.load();}
  disconnectedCallback(){clearInterval(this.timer);this.timer=null;}
  ws(type,extra={}){return this._hass.callWS({type:D+type,...extra});}
  async load(keepDraft=false){
    if(this.busy)return;
    this.busy=true;this.error="";this.render();
    try{
      const d=await this.ws("get");this.data=d;
      if(!keepDraft||!this.draft){this.draft=clone(d.config);this.dirty=false;}
      if(!this.timer)this.timer=setInterval(async()=>{if(!this.isConnected||this.busy||this.dirty)return;
        try{this.data=await this.ws("get");this.draft=clone(this.data.config);if(this.tab==="Overview")this.render();}catch{}},30000);
    }catch(e){this.error=e.message||String(e);}finally{this.busy=false;this.render();}
  }
  mark(){this.dirty=true;if(this.badge)this.badge.textContent="Unsaved changes";if(this.saveBtn)this.saveBtn.disabled=false;}
  async run(fn){
    this.busy=true;this.error="";this.notice="";this.render();
    try{await fn();}
    catch(e){this.error=e.message||String(e);}
    finally{this.busy=false;this.render();}
  }
  async save(){
    if(!this.dirty)return;
    if(this.draft.operating_mode==="managed"&&this.data.config.operating_mode!=="managed"&&!window.confirm("Enable experimental HVAC setpoint writes? First review Monitor Only decisions and disable competing automations. Only enabled heads will be managed."))return;
    await this.run(async()=>{
      this.data=await this.ws("save",{config:this.draft,revision:this.draft.revision});this.draft=clone(this.data.config);this.dirty=false;this.notice="Configuration saved. Startup grace period restarted.";
    });
  }
  action(name,data={}){
    if(this.dirty){this.error="Save or discard configuration changes before running actions.";this.render();return;}
    return this.run(async()=>{await this.ws("control",{action:name,data});this.data=await this.ws("get");this.draft=clone(this.data.config);this.notice="Action accepted."});
  }
  btn(label,fn,cls=""){const b=node("button",label,cls);b.type="button";b.disabled=this.busy;b.addEventListener("click",fn);return b;}
  section(parent,title,desc){const s=node("section",null,"card");s.append(node("h2",title));if(desc)s.append(node("p",desc,"muted"));parent.append(s);return s;}
  field(parent,label,value,cb,opts={}){
    const wrap=node("label",null,"field");const heading=node("span",label,"field-title");wrap.append(heading);
    let el;
    if(opts.options){
      el=node("select");
      for(const o of opts.options){const op=node("option",typeof o==="object"?o.label:o);op.value=typeof o==="object"?String(o.value):String(o);el.append(op);}
      if(value!==undefined&&value!==null&&![...el.options].some(x=>x.value===String(value))){
        const op=node("option",String(value)+" (not currently discovered)");op.value=String(value);el.append(op);
      }
      el.value=String(value??"");
    }else{
      el=node("input");el.type=opts.type||"text";
      if(el.type==="checkbox")el.checked=Boolean(value);else el.value=value??"";
      if(opts.min!==undefined)el.min=opts.min;if(opts.max!==undefined)el.max=opts.max;if(opts.step!==undefined)el.step=opts.step;
    }
    el.disabled=this.busy||!!opts.disabled;
    el.addEventListener("change",()=>{let v=el.type==="checkbox"?el.checked:opts.type==="number"?Number(el.value):el.value;cb(v);if(!opts.noDirty)this.mark();if(opts.refresh)this.render();});
    wrap.append(el);if(opts.help)wrap.append(node("small",opts.help));
    parent.append(wrap);return el;
  }
  selectMulti(parent,label,selected,options,cb,help){
    const box=node("div",null,"multi");box.append(node("h4",label));if(help)box.append(node("p",help,"muted"));
    for(const o of options){const value=typeof o==="object"?o.value:o;const name=typeof o==="object"?o.label:o;const row=node("label",null,"check");const input=node("input");input.type="checkbox";input.checked=selected.includes(value);input.disabled=this.busy;
      input.addEventListener("change",()=>{cb(input.checked?[...selected,value]:selected.filter(v=>v!==value));this.mark();this.render();});row.append(input,node("span",name));box.append(row);}
    parent.append(box);
  }
  entityOpts(domain,extraFilter){return [{label:"Not configured",value:""},...this.data.inventory.filter(x=>(!domain||x.domain===domain)&&(!extraFilter||extraFilter(x))).sort((a,b)=>a.name.localeCompare(b.name)).map(x=>({label:x.name+" · "+x.entity_id,value:x.entity_id}))];}
  entityField(parent,label,obj,key,domain,help,filter){this.field(parent,label,obj[key]||"",v=>obj[key]=v,{options:this.entityOpts(domain,filter),help});}
  objOpts(items,blank=false){return [...(blank?[{label:"Unassigned",value:""}]:[]),...items.map(x=>({label:x.name,value:x.id}))];}
  value(parent,label,value){const p=node("div",null,"metric");p.append(node("small",label),node("strong",value??"—"));parent.append(p);}
  details(parent,title){const d=node("details");d.append(node("summary",title));parent.append(d);return d;}
  open(parent,title){const o=this.details(parent,title);o.open=true;return o;}
  render(){
    const root=this.shadowRoot;root.replaceChildren();const style=node("style");style.textContent=`
      :host{display:block;color:var(--primary-text-color,#243040);background:var(--primary-background-color,#f4f6f8);min-height:100vh;font:14px system-ui,sans-serif}
      *{box-sizing:border-box} .wrap{max-width:1300px;margin:auto;padding:24px} header{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:15px}
      h1{margin:0;font-size:26px;letter-spacing:-.6px} h2{font-size:19px;margin:0 0 8px} h3{margin:12px 0 8px} h4{margin:8px 0}
      .sub,.muted,small{color:var(--secondary-text-color,#64748b)} .sub{font-size:12px}.grow{flex:1}.badge{border-radius:999px;background:var(--secondary-background-color,#e7edf3);padding:5px 10px;font-size:12px}
      nav{display:flex;gap:6px;overflow:auto;margin:0 0 18px;padding:4px 0;white-space:nowrap} button{cursor:pointer;border:1px solid var(--divider-color,#d5dce5);border-radius:8px;background:var(--card-background-color,#fff);color:inherit;padding:9px 13px;font:inherit;font-weight:550}
      button.primary,nav .active{background:var(--primary-color,#136b8b);color:var(--text-primary-color,#fff);border-color:transparent} button:disabled{opacity:.45;cursor:default}
      button.danger{color:#c24141} .card{border:1px solid var(--divider-color,#dce3eb);border-radius:12px;padding:17px;background:var(--card-background-color,#fff);margin:12px 0;box-shadow:0 1px 2px #00000008}
      .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}.metric{display:flex;flex-direction:column;gap:5px;padding:13px;background:var(--secondary-background-color,#f1f5f9);border-radius:8px}.metric strong{font-size:23px}
      .field{display:grid;gap:5px;margin:10px 0;min-width:0}.field-title{font-weight:600}input,select,textarea{font:inherit;color:inherit;background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#cbd5e1);border-radius:7px;padding:8px;max-width:100%;min-width:0}
      input[type=checkbox]{width:18px;height:18px;accent-color:var(--primary-color,#136b8b);padding:0} .check{display:flex;align-items:center;gap:7px;padding:4px}.multi{margin:10px 0}.error,.info{padding:12px;border-radius:8px;margin:10px 0;white-space:pre-wrap}
      .error{color:#b91c1c;background:#ef444415;border:1px solid #ef444450}.info{background:#16a34a10;border:1px solid #16a34a40} .warn{color:var(--warning-color,#d97706)} details{border-top:1px solid var(--divider-color,#e2e8f0);padding:10px 0} summary{font-weight:600;cursor:pointer} .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
      table{width:100%;border-collapse:collapse;font-size:13px} td,th{border-bottom:1px solid var(--divider-color,#e2e8f0);padding:7px;text-align:left;vertical-align:top} td input{width:75px}.scroll{overflow:auto} pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--secondary-background-color,#f1f5f9);padding:10px;border-radius:8px} .field small{line-height:1.5} .tag{font-size:12px;background:var(--secondary-background-color,#e2e8f0);border-radius:5px;padding:4px 7px}.pill{font-size:12px;color:var(--success-color,#15803d)} @media(max-width:650px){.wrap{padding:12px}.grid{grid-template-columns:1fr} h1{font-size:23px}}
    `;root.append(style);const wrap=node("main",null,"wrap");root.append(wrap);
    const header=node("header");const head=node("div");head.append(node("h1","Climate Manager"),node("div","Local climate control · "+(this.data?"v"+this.data.version:"Loading"),"sub"));header.append(head,node("div",null,"grow"));
    this.badge=node("span",this.dirty?"Unsaved changes":this.data?"Revision "+this.data.config.revision:"","badge");header.append(this.badge);
    header.append(this.btn("Refresh",()=>{if(!this.dirty||window.confirm("Discard unsaved changes?"))this.load();}));
    this.saveBtn=this.btn("Save changes",()=>this.save(),"primary");this.saveBtn.disabled=!this.dirty||this.busy;header.append(this.saveBtn);wrap.append(header);
    if(this.error)wrap.append(node("div",this.error,"error"));if(this.notice)wrap.append(node("div",this.notice,"info"));if(!this.data||!this.draft){wrap.append(node("p","Waiting for Climate Manager…"));return;}
    const nav=node("nav");for(const t of ["Overview","Equipment","Profiles & Schedule","Special Schedules","Settings","Simulator","Data & History","Help"]){nav.append(this.btn(t,()=>{this.tab=t;this.render();},this.tab===t?"active":""));}wrap.append(nav);
    const renderer={"Overview":"overview","Equipment":"equipment","Profiles & Schedule":"profiles","Special Schedules":"specials","Settings":"settings","Simulator":"simulator","Data & History":"dataPage","Help":"help"}[this.tab];this[renderer](wrap);
  }
  overview(parent){
    const d=this.data,c=this.draft;const top=this.section(parent,"Home overview","Pilot release — current modes are preserved. Monitor Only sends no HVAC commands.");
    const g=node("div",null,"grid");this.value(g,"Controller",({monitor:"Monitor Only",managed:"Managed",paused:"Paused"})[d.config.operating_mode]);this.value(g,"Home State",c.home_options[d.home_state]||"Unknown");this.value(g,"Head units",c.heads.length);this.value(g,"Heat pumps",c.pumps.length);top.append(g);
    this.field(top,"Controller operating mode",c.operating_mode,v=>c.operating_mode=v,{options:[{value:"monitor",label:"Monitor Only"},{value:"paused",label:"Paused"},{value:"managed",label:"Managed (experimental)"}],help:"Save changes to activate. Only individually enabled heads are eligible."});
    const actions=node("div",null,"row");for(const s of ["active","standby","hibernate"])actions.append(this.btn(c.home_options[s],()=>this.action("set_home_state",{home_state:s})));actions.append(this.btn("Evaluate now",()=>this.action("reconcile")));top.append(actions);
    const hs=this.section(parent,"Homecoming","Schedule the future transition to Active. In Monitor Only the scheduled action will not change the external helper.");hs.append(node("p","Scheduled: "+(d.runtime.homecoming?when(d.runtime.homecoming):"None")+(d.runtime.homecoming_missed?" · Last missed: "+when(d.runtime.homecoming_missed):"")));
    const i=node("input");i.type="datetime-local";hs.append(i,this.btn("Schedule",()=>{if(i.value)this.action("schedule_homecoming",{start:new Date(i.value).getTime()/1000});}),this.btn("Cancel",()=>this.action("schedule_homecoming")));
    const pp=this.section(parent,"Heat pumps","Observed modes come from active HVAC action; a configured mode conflict is informational only. No automatic changeover.");
    if(!d.pumps.length)pp.append(node("p","Add heat pumps under Equipment.","muted"));
    for(const p of d.pumps){const line=node("div",null,"card");line.append(node("h3",p.name),node("p",p.heads.length+" heads · observed "+p.observed_mode+" · "+(p.conflict?"Mode conflict":"No detected conflict"),p.conflict?"warn":"muted"),node("p",p.power_w===null?"Power unavailable":Math.round(p.power_w)+" W"));pp.append(line);}
    const sec=this.section(parent,"Head status","Desired policy vs actual setpoint. Heat/cool mode and power are never changed by this release.");
    for(const h of c.heads){
      const s=d.status[h.id]||{};const x=node("div",null,"card");const title=node("div",null,"row");title.append(node("h3",h.name),node("span",h.enabled?"Enabled":"Not managed","tag"));x.append(title);
      const r=node("div",null,"grid");this.value(r,"Room",s.room_f==null?"Unknown":s.room_f.toFixed(1)+" °F");this.value(r,"Setpoint",s.setpoint_f==null?"—":s.setpoint_f.toFixed(1)+" °F");this.value(r,"Desired",s.desired_f==null?"—":s.desired_f+" °F");x.append(r);
      x.append(node("p",(s.mode||"unknown")+" · "+(s.hvac_action||"")+" · "+((s.preview_only?"Preview for disabled head: ":"")+(s.reason||"Pending evaluation"))),node("p",titleCase(s.runtime_status||"waiting")+" · sensor: "+(s.sensor_source||"unknown"),"muted"));
      if(s.ramping)x.append(node("p","Recovery: "+(s.next_f==null?"Waiting":s.next_f+"°F")+" · "+titleCase(s.ramp_status||""),"warn"));
      if(d.runtime.overrides[h.id])x.append(node("p","Manual override until "+when(d.runtime.overrides[h.id].expires)));
      const m=node("div",null,"row");const input=node("input");input.type="number";input.min="45";input.max="95";input.value=s.setpoint_f??70;m.append(input,this.btn("Override °F",()=>this.action("set_manual_override",{entity_id:h.entity_id,temperature_f:Number(input.value)})),this.btn("Resume schedule",()=>this.action("clear_manual_override",{entity_id:h.entity_id})));x.append(m);sec.append(x);
    }
    if(!c.heads.length)sec.append(node("p","No configured heads. Open Equipment to add units; Monitor Only is safe while you configure.","muted"));
  }
  equipment(parent){
    const c=this.draft;const hp=this.section(parent,"Outdoor heat pumps","Select SPAN power/energy sensors. Never select a breaker switch. Floors are descriptive; head-to-pump assignments are explicit.");
    hp.append(this.btn("Add heat pump",()=>{c.pumps.push({id:id("pump"),name:"New heat pump",floors:[],model:"",power_entity:"",energy_entity:"",outdoor_entity:""});this.mark();this.render();}));
    for(const p of c.pumps){
      const d=this.open(hp,p.name);const g=node("div",null,"grid");d.append(g);
      this.field(g,"Name",p.name,v=>p.name=v);
      this.field(g,"Model (optional)",p.model,v=>p.model=v);
      this.field(g,"Supported floors (comma separated)",(p.floors||[]).join(", "),v=>p.floors=v.split(",").map(x=>x.trim()).filter(Boolean),{help:"May serve more than one floor."});
      this.entityField(g,"SPAN power sensor",p,"power_entity","sensor","Instantaneous power in W or kW.",e=>["W","kW"].includes(e.unit));
      this.entityField(g,"SPAN energy sensor",p,"energy_entity","sensor","Cumulative consumed energy in Wh or kWh.",e=>["Wh","kWh"].includes(e.unit));
      this.entityField(g,"Outdoor temperature",p,"outdoor_entity","sensor","Optional temperature associated with this heat pump.");
      d.append(node("p","Connected heads: "+c.heads.filter(h=>h.pump===p.id).map(h=>h.name).join(", ")));
      d.append(this.btn("Delete heat pump",()=>{if(c.heads.some(h=>h.pump===p.id)){this.error="Reassign its heads before deleting.";this.render();return;}c.pumps=c.pumps.filter(q=>q.id!==p.id);this.mark();this.render();},"danger"));
    }
    const unit=this.section(parent,"Indoor head units","Select the original climate entity, not a proxy. New heads are disabled until explicitly enabled.");
    const add=node("div",null,"row");const sel=node("select");sel.append(node("option","Select a climate entity"));
    sel.options[0].value="";for(const e of this.data.inventory.filter(x=>x.domain==="climate"&&!c.heads.some(h=>h.entity_id===x.entity_id))){const op=node("option",e.name+" · "+e.entity_id);op.value=e.entity_id;sel.append(op);}
    add.append(sel,this.btn("Add head",()=>{if(!sel.value)return;const e=this.data.inventory.find(x=>x.entity_id===sel.value);const base=e.entity_id.replace(/^climate\./,"").replace(/_climate$/,"");const exists=x=>this.data.inventory.some(y=>y.entity_id===x)?x:"";
      c.heads.push({id:id("head"),name:e.name,entity_id:e.entity_id,profile:c.profiles[0]?.id||"",pump:"",floor:e.floor_id||"",area_id:e.area_id||"",enabled:false,
      temperature_entity:"",humidity_entity:"",internal_entity:exists("binary_sensor."+base+"_internal_sensor"),standby_entity:exists("binary_sensor."+base+"_standby"),defrost_entity:exists("binary_sensor."+base+"_defrost"),preheat_entity:exists("binary_sensor."+base+"_preheat"),
      occupancy_entities:[],occupancy_approved:false,cover_entities:[],opening_entities:[],overrides:{}});this.mark();this.render();}));unit.append(add);
    unit.append(this.btn("Rediscover room sensors",()=>this.run(async()=>{this.data=await this.ws("rediscover");this.notice="Discovery refreshed. Unsaved configuration is retained."})));
    for(const h of c.heads){
      const d=this.open(unit,h.name);const g=node("div",null,"grid");d.append(g);
      this.field(g,"Name",h.name,v=>h.name=v);this.field(g,"Climate entity",h.entity_id,v=>h.entity_id=v,{options:this.entityOpts("climate")});
      this.field(g,"Profile",h.profile,v=>h.profile=v,{options:this.objOpts(c.profiles)});
      this.field(g,"Heat pump",h.pump,v=>h.pump=v,{options:this.objOpts(c.pumps,true)});
      this.field(g,"Floor display name",h.floor,v=>h.floor=v);
      const areas=[...new Map(this.data.inventory.filter(e=>e.area_id).map(e=>[e.area_id,e.area])).entries()].map(([value,label])=>({value,label}));
      this.field(g,"Room / area override",h.area_id,v=>h.area_id=v,{options:[{value:"",label:"Use climate entity area"},...areas]});
      this.field(g,"Enable climate management",h.enabled,v=>h.enabled=v,{type:"checkbox",help:"Monitor Only still prevents equipment commands."});
      for(const [label,k,domain,help] of [
        ["Physical room temperature","temperature_entity","sensor","Blank discovers source_entity_id from the existing mapped remote temperature alias. Select the original physical sensor, not its heartbeat alias."],
        ["Physical room humidity","humidity_entity","sensor","Blank discovers source_entity_id from the mapped humidity alias."],
        ["Internal sensor active","internal_entity","binary_sensor","Required to trust internal sensor fallback."],
        ["Standby","standby_entity","binary_sensor","Pause control during reported standby."],
        ["Defrost","defrost_entity","binary_sensor","Pause setpoint writes during defrost."],
        ["Preheat","preheat_entity","binary_sensor","Pause setpoint writes during equipment preheat."]])this.entityField(g,label,h,k,domain,help);
      const found=this.data.discovery[h.id]||{};const occ=(found.occupancy_entities||[]);d.append(node("p","Area-discovered presence candidates: "+(occ.join(", ")||"None"),"muted"));
      this.selectMulti(d,"Approved presence sources",h.occupancy_entities||[],this.entityOpts("binary_sensor",e=>["presence","occupancy","motion"].includes(e.device_class)).slice(1),v=>h.occupancy_entities=v,"Discovery alone never changes occupancy policy.");
      this.field(d,"Allow selected sensors to influence policy",h.occupancy_approved,v=>h.occupancy_approved=v,{type:"checkbox"});
      this.selectMulti(d,"Additional window coverings",h.cover_entities||[],this.entityOpts("cover").slice(1),v=>h.cover_entities=v);
      this.selectMulti(d,"Additional opening sensors",h.opening_entities||[],this.entityOpts("binary_sensor",e=>["window","door","opening"].includes(e.device_class)).slice(1),v=>h.opening_entities=v);
      this.overrides(d,h);d.append(this.btn("Remove head",()=>{if(window.confirm("Remove this management assignment? The original climate entity is unchanged.")){c.heads=c.heads.filter(x=>x.id!==h.id);this.mark();this.render();}},"danger"));
    }
  }
  overrides(parent,obj){
    const d=this.details(parent,"Inherited settings / overrides");const keys=["ramp_enabled","ramp_threshold_f","ramp_step_f","ramp_interval_minutes","ramp_max_minutes","ramp_allow_internal","stale_minutes","occupancy_grace_minutes","manual_duration_minutes","manual_next_schedule","manual_detection"];
    for(const k of keys){
      const inherited=this.draft.settings[k];const set=Object.hasOwn(obj.overrides||{},k);const row=node("div",null,"row");
      this.field(row,SETTINGS[k][0]+" · "+(set?"Override":"Inherited"),set?obj.overrides[k]:inherited,v=>{obj.overrides??={};obj.overrides[k]=v;},{type:typeof inherited==="boolean"?"checkbox":"number",step:"any",help:SETTINGS[k][1]});
      if(set)row.append(this.btn("Reset",()=>{delete obj.overrides[k];this.mark();this.render();}));d.append(row);
    }
  }
  tempTable(parent,p,periods,away){
    const sc=node("div",null,"scroll");const t=node("table");const top=node("tr");for(const x of ["Schedule","Heat °F","Cool °F"])top.append(node("th",x));t.append(top);
    const rows=[...periods,...(away?[{id:"standby",name:"Standby"},{id:"hibernate",name:"Hibernate"}]:[])];for(const per of rows){
      const tr=node("tr");tr.append(node("td",per.name));for(const m of ["heat","cool"]){const td=node("td");const n=node("input");n.type="number";n.min="45";n.max="95";n.step=".5";n.value=p[m][per.id];n.addEventListener("change",()=>{p[m][per.id]=Number(n.value);this.mark()});td.append(n);tr.append(td);}t.append(tr);
    }sc.append(t);parent.append(sc);
  }
  profiles(parent){
    const c=this.draft;const s=this.section(parent,"Daily schedule","The period with the latest start applies, wrapping through midnight. This pilot supports a common daily schedule; day-type/date exceptions follow later.");
    for(const p of c.periods){const r=node("div",null,"row");this.field(r,"Period",p.name,v=>p.name=v);this.field(r,"Start",p.start,v=>p.start=v,{type:"time"});r.append(this.btn("Delete",()=>{if(c.periods.length===1)return;for(const x of [...c.profiles,...c.specials]){delete x.heat[p.id];delete x.cool[p.id];if(x.occupancy)x.occupancy.periods=x.occupancy.periods.filter(y=>y!==p.id);}c.periods=c.periods.filter(x=>x.id!==p.id);this.mark();this.render();},"danger"));s.append(r);}
    s.append(this.btn("Add schedule period",()=>{const p={id:id("period"),name:"New period",start:"12:00"};c.periods.push(p);for(const x of [...c.profiles,...c.specials]){x.heat[p.id]=70;x.cool[p.id]=75;}this.mark();this.render();}));
    const profiles=this.section(parent,"Climate profiles","All temperatures are stored in °F, converted to Home Assistant's configured unit for commands.");
    profiles.append(this.btn("New profile",()=>{const p={id:id("profile"),name:"New profile",heat:{},cool:{},occupancy:{enabled:false,periods:[],heat:70,cool:75},overrides:{}};for(const k of [...c.periods.map(x=>x.id),"standby","hibernate"]){p.heat[k]=k==="hibernate"?60:68;p.cool[k]=k==="hibernate"?85:75;}c.profiles.push(p);this.mark();this.render();}));
    for(const p of c.profiles){const d=this.open(profiles,p.name);this.field(d,"Name",p.name,v=>p.name=v);this.tempTable(d,p,c.periods,true);
      this.field(d,"Occupancy comfort",p.occupancy.enabled,v=>p.occupancy.enabled=v,{type:"checkbox"});
      this.selectMulti(d,"Eligible occupied periods",p.occupancy.periods,c.periods.map(x=>({label:x.name,value:x.id})),v=>p.occupancy.periods=v);
      const g=node("div",null,"grid");this.field(g,"Occupied heating °F",p.occupancy.heat,v=>p.occupancy.heat=v,{type:"number",min:45,max:95});this.field(g,"Occupied cooling °F",p.occupancy.cool,v=>p.occupancy.cool=v,{type:"number",min:45,max:95});d.append(g);
      this.overrides(d,p);const actions=node("div",null,"row");actions.append(this.btn("Duplicate",()=>{const np=clone(p);np.id=id("profile");np.name=p.name+" copy";c.profiles.push(np);this.mark();this.render();}),this.btn("Delete",()=>{if(c.heads.some(h=>h.profile===p.id)||c.specials.some(x=>x.profiles.includes(p.id))){this.error="Reassign heads and Special Schedules before deleting this profile.";this.render();return;}c.profiles=c.profiles.filter(x=>x.id!==p.id);this.mark();this.render();},"danger"));d.append(actions);
    }
  }
  specials(parent){
    const c=this.draft;const s=this.section(parent,"Special Schedules","Highest priority wins; equal priority uses stable ID order. Eligibility is checked against Home State.");
    s.append(this.btn("New Special Schedule",()=>{const p={id:id("special"),name:"New Special Schedule",profiles:c.profiles.length?[c.profiles[0].id]:[],states:["active"],priority:50,default_minutes:360,heat:{},cool:{}};for(const a of c.periods){p.heat[a.id]=70;p.cool[a.id]=74;}c.specials.push(p);this.mark();this.render();}));
    for(const p of c.specials){
      const d=this.open(s,p.name);const run=this.data.runtime.specials[p.id];
      d.append(node("p",run?"Enabled · expires "+when(run.end):"Inactive","muted"));
      this.field(d,"Name",p.name,v=>p.name=v);
      this.selectMulti(d,"Affected climate profiles",p.profiles,c.profiles.map(x=>({label:x.name,value:x.id})),v=>p.profiles=v);
      this.selectMulti(d,"Eligible Home States",p.states,Object.entries(c.home_options).map(([value,label])=>({value,label})),v=>p.states=v);
      const gr=node("div",null,"grid");this.field(gr,"Priority",p.priority,v=>p.priority=v,{type:"number",min:0,max:1000,help:"Highest eligible priority wins."});this.field(gr,"Default minutes",p.default_minutes,v=>p.default_minutes=v,{type:"number",min:0,help:"0 means no expiry."});d.append(gr);
      this.tempTable(d,p,c.periods,false);
      const row=node("div",null,"row");const duration=node("input");duration.type="number";duration.value=p.default_minutes;duration.min="0";duration.title="Activation duration in minutes";
      row.append(duration,this.btn("Activate",()=>this.action("activate_special_schedule",{special_id:p.id,duration_minutes:Number(duration.value)})),this.btn("Deactivate",()=>this.action("deactivate_special_schedule",{special_id:p.id})),this.btn("Duplicate",()=>{const q=clone(p);q.id=id("special");q.name=p.name+" copy";c.specials.push(q);this.mark();this.render();}),this.btn("Delete",()=>{c.specials=c.specials.filter(x=>x.id!==p.id);this.mark();this.render();},"danger"));d.append(row);
    }
  }
  settings(parent){
    const c=this.draft;const hs=this.section(parent,"Home State and navigation","Use the existing input_select or retain the integration's local state. Display labels map to stable internal keys.");
    this.entityField(hs,"Home State helper",c,"home_state_entity","input_select","Leaving blank uses the integration's local Home State.");
    for(const k of ["active","standby","hibernate"])this.field(hs,k+" option",c.home_options[k],v=>c.home_options[k]=v);
    this.field(hs,"Sidebar title",c.sidebar_title,v=>c.sidebar_title=v,{help:"Takes effect after restart."});this.field(hs,"Sidebar icon",c.sidebar_icon,v=>c.sidebar_icon=v,{help:"MDI icon name; restart required."});
    const env=this.section(parent,"Weather, solar and ERV","Read-only entity associations. No direct equipment power switching.");
    this.entityField(env,"Weather entity",c,"weather_entity","weather","Actual weather entity observations; unknown or unavailable remain missing.");
    const opts=this.entityOpts("sensor").slice(1);
    this.selectMulti(env,"Environment sensors",c.environment_entities,opts,v=>c.environment_entities=v,"Outdoor humidity, wind, cloud cover, solar production and other environment measurements.");
    this.selectMulti(env,"ERV telemetry entities",c.erv_entities,this.data.inventory.filter(e=>["sensor","binary_sensor","fan","select","switch"].includes(e.domain)).map(x=>({value:x.entity_id,label:x.name+" · "+x.entity_id})),v=>c.erv_entities=v);
    const s=this.section(parent,"Controller and telemetry defaults","Settings may be overridden by eligible profile/device settings. Reserved future features are disabled.");
    const gr=node("div",null,"grid");s.append(gr);
    for(const [k,[label,help]] of Object.entries(SETTINGS)){
      const v=c.settings[k];this.field(gr,label,v,n=>c.settings[k]=n,{type:typeof v==="boolean"?"checkbox":"number",step:"any",help,disabled:["notification_enabled","adaptive_recovery_enabled","demand_management_enabled","manual_reset_expiry"].includes(k)});
    }
  }
  simulator(parent){
    const c=this.draft;const s=this.section(parent,"Policy simulator","Uses the same policy resolver with your unsaved draft. Never sends HVAC commands. Equipment rounding and runtime command gating occur separately.");
    const g=node("div",null,"grid");s.append(g);this.sim??={home_state:"active",hvac_mode:"heat",occupied:false,entity_id:""};
    for(const [k,opts] of [["home_state",["active","standby","hibernate"]],["hvac_mode",["heat","cool","off"]],["entity_id",[{value:"",label:"All heads"},...c.heads.map(h=>({value:h.entity_id,label:h.name}))]]])this.field(g,titleCase(k),this.sim[k],v=>this.sim[k]=v,{options:opts,noDirty:true});
    this.field(g,"Occupied",this.sim.occupied,v=>this.sim.occupied=v,{type:"checkbox",noDirty:true});
    this.field(g,"Local date and time (optional)",this.sim.datetime||"",v=>this.sim.datetime=v,{type:"datetime-local",noDirty:true});
    this.sim.special_ids??=[];const choices=node("div");choices.append(node("h4","Simulated Special Schedules"));
    for(const a of c.specials){const row=node("label",null,"check");const ck=node("input");ck.type="checkbox";ck.checked=this.sim.special_ids.includes(a.id);ck.onchange=()=>{this.sim.special_ids=ck.checked?[...this.sim.special_ids,a.id]:this.sim.special_ids.filter(x=>x!==a.id);};row.append(ck,node("span",a.name));choices.append(row);}s.append(choices);
    s.append(this.btn("Preview policy",()=>this.run(async()=>{const data={...this.sim,config:this.draft};if(!data.datetime)delete data.datetime;else data.datetime=new Date(data.datetime).toISOString();this.simResult=await this.ws("query",{action:"simulate_policy",data});})));
    if(this.simResult){for(const r of this.simResult.decisions){const d=node("div",null,"card");d.append(node("strong",r.name),node("p",(r.desired_f==null?"No change":r.desired_f+"°F")+" · "+r.reason));s.append(d);}}
  }
  dataPage(parent){
    const s=this.section(parent,"Data & exports","5-minute snapshots, UTC hourly/daily summaries and state transitions. The pilot does not yet compute exact interval state durations or per-head energy.");
    s.append(node("p","Database: "+(this.data.storage.bytes!==undefined?(this.data.storage.bytes/1e6).toFixed(2)+" MB":"Not yet sampled")));
    if(this.data.storage.error)s.append(node("div",this.data.storage.error,"error"));
    const days=node("input");days.type="number";days.min=1;days.max=365;days.value=7;const privacy=node("label",null,"check");const ck=node("input");ck.type="checkbox";ck.checked=true;privacy.append(ck,node("span","Include occupancy fields (exports may still reveal household activity)"));
    s.append(node("p","Export number of days:"),days,privacy,this.btn("Generate ZIP",()=>this.run(async()=>{
      const r=await this.ws("export",{days:Number(days.value),include_occupancy:ck.checked});
      const raw=Uint8Array.from(atob(r.base64),c=>c.charCodeAt(0));const u=URL.createObjectURL(new Blob([raw],{type:"application/zip"}));const a=node("a");a.href=u;a.download=r.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);this.notice="Export generated.";
    })));
    const b=this.section(parent,"Configuration backup","Local file downloads are private until you choose to share. Import replaces the draft; review and save manually.");
    b.append(this.btn("Download configuration",()=>{const u=URL.createObjectURL(new Blob([JSON.stringify(this.draft,null,2)],{type:"application/json"}));const a=node("a");a.href=u;a.download="climate-manager-configuration.json";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}));
    const inp=node("input");inp.type="file";inp.accept=".json,application/json";inp.onchange=async()=>{try{const draft=JSON.parse(await inp.files[0].text());if(draft.schema!==1)throw Error("Unsupported schema");if(!window.confirm("Replace the unsaved draft with the imported configuration? It will start in Monitor Only."))return;draft.revision=this.data.config.revision;draft.operating_mode="monitor";this.draft=draft;this.mark();this.render();}catch(e){this.error=e.message;this.render();}};b.append(inp);
    for(const h of [...this.data.history].reverse()){const row=node("div",null,"row");row.append(node("span","Revision "+h.revision+" · "+when(h.saved_at)),this.btn("Restore in Monitor Only",()=>{if(this.dirty){this.error="Save or discard the draft first.";this.render();return;}if(window.confirm("Restore this configuration revision in Monitor Only?"))this.run(async()=>{this.data=await this.ws("restore",{revision:h.revision,current_revision:this.data.config.revision});this.draft=clone(this.data.config);this.dirty=false;this.notice="Revision restored."});}));b.append(row);}
    const hist=this.section(parent,"Decision history","Recent recorded decisions; flushed at each five-minute telemetry interval.");
    hist.append(this.btn("Load last 7 days",()=>this.run(async()=>{this.history=(await this.ws("history",{days:7})).decisions;})));
    for(const h of this.history){const row=node("div",null,"card");row.append(node("strong",(h.name||h.head)+" · "+when(h.ts)),node("p",(h.desired_f??"—")+"°F · "+h.reason+" · "+h.runtime_status));hist.append(row);}
  }
  help(parent){
    const s=this.section(parent,"Commissioning checklist","0.1.0 pilot. Stay in Monitor Only until the policy decisions and actual equipment metadata have been reviewed.");
    for(const x of ["Configure each outdoor heat pump and SPAN sensors.","Add head entities, assign profiles/floors/pumps and verify physical temperature sensors.","Import your private policy JSON or edit the starter schedules.","Observe Monitor Only across a complete daily cycle.","Enable one head only; disable competing setpoint automations before Managed.","Verify setpoint rounding, manual override behavior, startup and missing-data behavior."])s.append(node("p","• "+x));
    const g=this.section(parent,"Glossary","All temperatures in policy configuration are °F, independent of Home Assistant display units.");
    for(const [a,b] of [["Home State","Active, Standby or Hibernate; chooses the normal policy."],["Profile","Reusable heating/cooling schedule and comfort settings."],["Special Schedule","Temporary eligible policy with start, expiry and priority."],["Desired temperature","Policy-resolved final target before equipment-specific rounding."],["Setpoint","Temperature currently requested of the head unit."],["Recovery","Incremental setpoint transition that increases demand."],["Monitor Only","No equipment commands; preview policies for all configured heads and collect history."],["Managed","Writes setpoints on configured, enabled heat/cool heads; never changes modes/power."],["Paused","No automatic equipment writes; telemetry continues if enabled."]])g.append(node("h4",a),node("p",b));
    const r=this.section(parent,"Release boundaries","Direct outdoor mode prioritization, Decluttering Card Plus floor cards, alert delivery, adaptive recovery, demand management, thermal modeling, calendar integration and advanced analytics are later milestones. The current UI and API require administrator access.");r.append(node("p","No custom ESPHome modifications required. Climate Sensor Mapping stays separate."));
  }
}
if(!customElements.get("climate-manager-panel"))customElements.define("climate-manager-panel",ClimateManagerPanel);
