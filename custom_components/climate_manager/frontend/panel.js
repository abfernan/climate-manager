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
const ageLabel = n=>Number.isFinite(n)?n.toFixed(1)+" min":"—";
const SETTINGS = {
  evaluation_seconds:["Evaluation interval (seconds)","Checks policies, occupancy, expiry and sensor freshness. Actual timer resolution is 15 seconds."],
  startup_grace_seconds:["Startup/configuration grace (seconds)","No automatic HVAC setpoint writes during the grace period. Opted-in sensor delivery is separate."],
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
  stale_minutes:["Temperature freshness (minutes)","Checks true temperature reports when a Zigbee monitor is linked; otherwise uses HA state timestamp. Monitor timeout may be tighter."],
  humidity_stale_minutes:["Humidity freshness (minutes)","Independent humidity timeout. Other messages never renew a measurement."],
  activity_stale_minutes:["Zigbee connectivity observation (minutes)","Classify recent or quiet device activity. This does not renew temperature or humidity freshness."],
  report_gap_warning_minutes:["Report gap warning (minutes)","Diagnostic warning for real Zigbee reports beyond the expected interval. Does not invalidate measurements or change control."],
  occupancy_grace_minutes:["Vacancy delay (minutes)","Retain occupied state after approved sensors report OFF; unknown sensors remain unknown."],
  sensor_push_master:["Enable ESPHome sensor delivery","Master opt-in for direct numeric sensor pushes. In Monitor Only, setpoints are still untouched; enabled sensor delivery is independent. Paused stops delivery."],
  sensor_push_interval_seconds:["Sensor push interval (seconds)","Resend a verified usable reading via the configured ESPHome action. Timer resolution is five seconds."],
  sensor_push_freshness_minutes:["Sensor push freshness limit (minutes)","Maximum age of a verified report; a tighter monitor or head freshness limit always wins."],
  sensor_push_on_report:["Push immediately on real reports","Send on a fresh measurement event even if its numeric value did not change."],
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
const SETTINGS_GROUPS = [
  ["Gradual recovery","Configure demand-increasing temperature transitions.",["ramp_enabled","ramp_threshold_f","ramp_step_f","ramp_interval_minutes","ramp_max_minutes","ramp_on_schedule","ramp_on_occupancy","ramp_on_special","ramp_on_home_state"]],
  ["Manual overrides","Choose when control returns to the schedule.",["manual_detection","manual_duration_minutes","manual_next_schedule","manual_cancel_on_away","manual_reset_expiry"]],
  ["Occupancy","Comfort after detected presence.",["occupancy_grace_minutes"]],
  ["Safeguards","Freshness and equipment command limits.",["stale_minutes","humidity_stale_minutes","activity_stale_minutes","report_gap_warning_minutes","ramp_allow_internal","meter_stale_minutes","startup_grace_seconds","command_spacing_seconds"]],
  ["ESPHome sensor delivery","Opt-in numeric temperature/humidity push; separate from climate policy.",["sensor_push_master","sensor_push_interval_seconds","sensor_push_freshness_minutes","sensor_push_on_report"]],
  ["Data collection","Choose which read-only observations are retained.",["telemetry_enabled","occupancy_telemetry","weather_telemetry","cover_telemetry","energy_telemetry","erv_telemetry"]],
  ["Data retention & storage","Set the database budget and retention windows.",["retention_5m_days","retention_hourly_days","retention_events_days","storage_limit_mb"]],
  ["Advanced","Controller evaluation and registry discovery.",["evaluation_seconds","discovery_hours"]],
  ["Future optimization & notifications","Reserved settings; not active in this release.",["adaptive_recovery_enabled","demand_management_enabled","notification_enabled"]]
];
const option = x=>typeof x==="object"?{label:String(x.label??x.value),value:String(x.value)}:{label:String(x),value:String(x)};
// Merge deliberately preserves existing records/settings; IDs are stable. Missing
// records are added only when their references can be validated before saving.
function mergeConfig(current,incoming){
  const out=clone(current);const notes=[];
  const periods=new Set(current.periods.map(p=>p.id));
  const compatible=incoming.periods.every(p=>periods.has(p.id))&&incoming.periods.length===periods.size;
  for(const key of ["profiles","specials","pumps","heads"]){
    let n=0,retained=0,skipped=0;
    for(const item of incoming[key]||[]){
      const match=out[key].find(x=>x.id===item.id||(key==="heads"&&x.entity_id===item.entity_id));
      if(match){retained++;continue;}
      if((key==="profiles"||key==="specials")&&!compatible){skipped++;continue;}
      if(key==="specials"&&!item.profiles.every(p=>out.profiles.some(x=>x.id===p))){skipped++;continue;}
      if(key==="pumps"&&item.energy_entity&&out.pumps.some(p=>p.energy_entity===item.energy_entity)){skipped++;continue;}
      if(key==="heads"&&(!out.profiles.some(p=>p.id===item.profile)||(item.pump&&!out.pumps.some(p=>p.id===item.pump)))){skipped++;continue;}
      out[key].push(key==="heads"?{...clone(item),sensor_push_enabled:false}:clone(item));n++;
    }
    notes.push(titleCase(key)+": "+n+" added, "+retained+" matching records kept"+(skipped?", "+skipped+" skipped (incompatible references)":""));
  }
  for(const key of ["environment_entities","erv_entities"])out[key]=[...new Set([...(out[key]||[]),...(incoming[key]||[])])];
  out.operating_mode="monitor";return {config:out,notes};
}
class ClimateManagerPanel extends HTMLElement {
  constructor(){super();this.attachShadow({mode:"open"});this.tab="Overview";this.data=null;this.draft=null;this.dirty=false;this.busy=false;this.error="";this.notice="";this.history=[];this.epoch=0;this.expanded=new Set();this.selectedHeads=new Set();this.optsCache=new Map();this.energy=null;this.energyError=false;this.pumpEnergyViews=new Map();this.analysisPeriod="today";this.analysisData=null;this.analysisPump="";this.analysisToken=0;this.sensorData=null;this.sensorLoading=false;this.sensorError="";this.sensorFilter="";this.sensorOnlyIssues=false;}
  set hass(h){this._hass=h;if(this.isConnected&&!this.data&&!this.busy)this.load();}
  set narrow(v){this._narrow=v;}
  set panel(v){this._panel=v;}
  connectedCallback(){this.render();if(this._hass&&!this.data)this.load();else if(this.data)this.startTimer();}
  disconnectedCallback(){clearInterval(this.timer);this.timer=null;this.epoch++;}
  ws(type,extra={}){return this._hass.callWS({type:D+type,...extra});}
  accept(d,replaceDraft){
    if(d.inventory){this.optsCache.clear();this.inventoryIndex=new Map(d.inventory.map(e=>[e.entity_id,e]));this.domainCache=new Map();for(const e of d.inventory){if(!this.domainCache.has(e.domain))this.domainCache.set(e.domain,[]);this.domainCache.get(e.domain).push(e);}}
    else d.inventory=this.data?.inventory||[];
    this.data=d;
    if(replaceDraft){this.draft=clone(d.config);this.dirty=false;this.epoch++;}
  }
  async load(keepDraft=false){
    if(this.busy)return;
    this.busy=true;this.error="";this.render();
    try{this.accept(await this.ws("get"),!keepDraft||!this.draft);this.startTimer();}
    catch(e){this.error=e.message||String(e);}finally{this.busy=false;this.render();}
    if(this.tab==="Overview")this.loadEnergy();
    if(this.tab==="Sensors")this.loadSensors();
  }
  startTimer(){if(!this.timer)this.timer=setInterval(()=>this.refreshStatus(),30000);}
  async refreshStatus(){
    if(this.tab==="Sensors"){this.loadSensors();return;}
    // A live response must never replace a draft or invalidate the objects bound to a form.
    if(!this.isConnected||this.busy||this.dirty||this.tab!=="Overview"||this.polling)return;
    const epoch=this.epoch;this.polling=true;
    try{
      const d=await this.ws("get",{inventory:false});
      if(!this.isConnected||this.busy||this.dirty||this.tab!=="Overview"||epoch!==this.epoch)return;
      if(d.config.revision!==this.draft.revision){this.notice="Configuration changed in another session. Refresh to load the latest revision.";this.render();return;}
      this.accept(d,false);this.render();this.loadEnergy();
    }catch{}finally{this.polling=false;}
  }
  async loadEnergy(){
    if(!this.isConnected||this.energyLoading||this.tab!=="Overview"||this.busy)return;
    const epoch=this.epoch;this.energyLoading=true;
    try{const data=await this.ws("energy_overview");if(this.isConnected&&epoch===this.epoch&&this.tab==="Overview"&&!this.dirty&&!this.busy){this.energy=data;this.energyError=false;this.updateEnergy();}}
    catch{if(this.isConnected&&epoch===this.epoch&&this.tab==="Overview"&&!this.dirty&&!this.busy){this.energy=null;this.energyError=true;this.updateEnergy();}}finally{this.energyLoading=false;}
  }
  async loadSensors(){
    if(!this.isConnected||this.tab!=="Sensors"||this.sensorLoading||this.busy)return;
    this.sensorLoading=true;const epoch=this.epoch;
    try{const data=await this.ws("sensor_overview");
      if(this.isConnected&&this.tab==="Sensors"&&epoch===this.epoch){this.sensorData=data;this.sensorError="";}
    }catch(e){if(this.tab==="Sensors"&&epoch===this.epoch)this.sensorError=e.message||String(e);}
    finally{this.sensorLoading=false;if(this.isConnected&&this.tab==="Sensors"&&epoch===this.epoch)this.render();}
  }
  changeTab(t){if(this.tab===t)return;this.tab=t;this.epoch++;this.render();if(t==="Overview")this.loadEnergy();if(t==="Sensors")this.loadSensors();}
  mark(){this.dirty=true;this.epoch++;if(this.badge)this.badge.textContent="Unsaved changes";if(this.saveBtn)this.saveBtn.disabled=false;}
  async run(fn,label="Working…"){
    if(this.busy)return;
    this.busy=true;this.epoch++;this.error="";this.notice="";
    if(this.badge)this.badge.textContent=label;
    for(const el of this.shadowRoot.querySelectorAll("button,input,select,textarea"))el.disabled=true;
    try{await fn();}
    catch(e){this.error=e.message||String(e);}
    finally{this.busy=false;this.render();}
    if(this.tab==="Overview")this.loadEnergy();
    if(this.tab==="Sensors")this.loadSensors();
  }
  async save(){
    if(!this.dirty||this.busy)return;
    if(this.draft.operating_mode==="managed"&&this.data.config.operating_mode!=="managed"&&!window.confirm("Enable experimental HVAC setpoint writes? First review Monitor Only decisions and disable competing automations. Only enabled heads will be managed."))return;
    if(this.draft.settings?.sensor_push_master&&!this.data.config.settings?.sensor_push_master&&!window.confirm("Enable actual ESPHome sensor delivery for opted-in heads? Confirm the ESPHome report actions and temperature source are installed. Setpoint policy is unchanged."))return;
    const snapshot=clone(this.draft);
    await this.run(async()=>{
      const saved=await this.ws("save",{config:snapshot,revision:snapshot.revision});
      this.accept(saved,true);this.energy=null;this.energyError=false;this.analysisData=null;this.analysisToken++;this.analysisLoading=false;const assigned=saved.config.heads.filter(h=>h.pump).length;
      this.notice="Saved revision "+saved.config.revision+" · "+assigned+" of "+saved.config.heads.length+" heads assigned"+(saved.save_duration_ms!=null?" · server "+(saved.save_duration_ms/1000).toFixed(2)+"s":"")+". Startup grace restarted.";
    },"Saving configuration…");
  }
  action(name,data={}){
    if(this.dirty){this.error="Save or discard configuration changes before running actions.";this.render();return;}
    return this.run(async()=>{await this.ws("control",{action:name,data});this.accept(await this.ws("get",{inventory:false}),true);this.notice="Action accepted.";});
  }
  btn(label,fn,cls=""){const b=node("button",label,cls);b.type="button";b.disabled=this.busy;b.addEventListener("click",fn);return b;}
  section(parent,title,desc){const s=node("section",null,"card");s.append(node("h2",title));if(desc)s.append(node("p",desc,"muted"));parent.append(s);return s;}
  field(parent,label,value,cb,opts={}){
    const wrap=node("div",null,"field");const heading=node("span",label,"field-title");wrap.append(heading);
    let el;
    const changed=v=>{cb(v);if(!opts.noDirty)this.mark();if(opts.refresh)this.render();};
    if(opts.options&&(opts.search||opts.options.length>12)){
      el=this.picker(wrap,label,value,opts.options,changed,!!opts.disabled);
    }else if(opts.options){
      el=node("select");
      for(const o of opts.options.map(option)){const op=node("option",o.label);op.value=o.value;el.append(op);}
      if(value!==undefined&&value!==null&&![...el.options].some(x=>x.value===String(value))){const op=node("option",String(value)+" (not currently discovered)");op.value=String(value);el.append(op);}
      el.value=String(value??"");el.addEventListener("change",()=>changed(el.value));wrap.append(el);
    }else{
      el=node("input");el.type=opts.type||"text";
      if(el.type==="checkbox")el.checked=Boolean(value);else el.value=value??"";
      if(opts.min!==undefined)el.min=opts.min;if(opts.max!==undefined)el.max=opts.max;if(opts.step!==undefined)el.step=opts.step;
      el.addEventListener("change",()=>changed(el.type==="checkbox"?el.checked:opts.type==="number"?Number(el.value):el.value));wrap.append(el);
    }
    el.setAttribute("aria-label",label);el.disabled=this.busy||!!opts.disabled;
    if(opts.help)wrap.append(node("small",opts.help));
    parent.append(wrap);return el;
  }
  picker(parent,label,value,options,cb,disabled=false){
    const choices=options.map(option),wrap=node("div",null,"picker");
    let selected=String(value??"");const caption=()=>choices.find(x=>x.value===selected)?.label||(selected?selected+" (not discovered)":"Select…");
    const button=this.btn(caption(),()=>toggle(!open),"picker-button");button.disabled=this.busy||disabled;
    button.setAttribute("aria-haspopup","listbox");button.setAttribute("aria-expanded","false");button.setAttribute("aria-label",label);
    const menu=node("div",null,"picker-menu");menu.hidden=true;
    const input=node("input");input.type="search";input.placeholder="Filter by name or entity ID";input.setAttribute("aria-label","Filter "+label);
    const list=node("div",null,"picker-results");list.setAttribute("role","listbox");
    const count=node("small");let open=false,shown=[],active=0;
    const choose=o=>{selected=o.value;button.textContent=caption();toggle(false);cb(selected);button.focus();};
    const renderResults=()=>{const q=input.value.trim().toLowerCase();const matches=choices.filter(o=>!q||(o.label+" "+o.value).toLowerCase().includes(q));shown=matches.slice(0,35);active=0;list.replaceChildren();
      for(const [i,o] of shown.entries()){const b=this.btn(o.label,()=>choose(o),"picker-option");b.setAttribute("role","option");b.setAttribute("aria-selected",String(o.value===selected));b.dataset.index=String(i);list.append(b);}count.textContent=matches.length>35?"Showing 35 of "+matches.length+" · type to narrow":matches.length+" matches";
    };
    const toggle=state=>{open=state;menu.hidden=!open;button.setAttribute("aria-expanded",String(open));if(open){input.value="";renderResults();input.focus();}};
    input.oninput=renderResults;
    input.onkeydown=e=>{if(e.key==="Escape"){toggle(false);button.focus();e.preventDefault();}else if(e.key==="ArrowDown"&&shown.length){active=0;list.children[active]?.focus();e.preventDefault();}else if(e.key==="Enter"&&shown.length){e.preventDefault();choose(shown[active]||shown[0]);}};
    list.onkeydown=e=>{const idx=Number(e.target.dataset.index);if(e.key==="Escape"){toggle(false);button.focus();}else if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();const n=idx+(e.key==="ArrowDown"?1:-1);if(n<0)input.focus();else list.children[Math.min(n,shown.length-1)]?.focus();}};
    wrap.addEventListener("focusout",e=>{if(e.relatedTarget&&!wrap.contains(e.relatedTarget))toggle(false);});
    menu.append(input,count,list);wrap.append(button,menu);parent.append(wrap);return button;
  }
  selectMulti(parent,label,selected,options,cb,help){
    const box=node("div",null,"multi");box.append(node("h4",label));if(help)box.append(node("p",help,"muted"));
    let values=[...selected];const choices=options.map(option);const rows=node("div",null,"chips");
    const add=node("div",null,"row");let pending="";
    const update=()=>{
      rows.replaceChildren();for(const v of values){const chip=node("span",null,"chip");chip.append(node("span",choices.find(o=>o.value===v)?.label||v),this.btn("×",()=>{values=values.filter(x=>x!==v);cb([...values]);this.mark();update();},"chip-remove"));rows.append(chip);}
      if(!values.length)rows.append(node("small","None selected"));
      add.replaceChildren();pending="";
      this.picker(add,label,"",[{label:"Select an entity…",value:""},...choices.filter(o=>!values.includes(o.value))],v=>{pending=v;addBtn.disabled=!v;});
      const addBtn=this.btn("Add",()=>{if(pending&&!values.includes(pending)){values.push(pending);cb([...values]);this.mark();update();}},"secondary");addBtn.disabled=true;add.append(addBtn);
    };box.append(rows,add);parent.append(box);update();
  }
  entityOpts(domain,extraFilter,key=""){
    const cacheKey=domain+"|"+key;if((!extraFilter||key)&&this.optsCache.has(cacheKey))return this.optsCache.get(cacheKey);
    const list=domain?this.domainCache?.get(domain)||[]:this.data.inventory;
    const result=[{label:"Not configured",value:""},...list.filter(x=>!extraFilter||extraFilter(x)).slice().sort((a,b)=>a.name.localeCompare(b.name)).map(x=>({label:x.name+" · "+x.entity_id,value:x.entity_id}))];
    if(!extraFilter||key)this.optsCache.set(cacheKey,result);return result;
  }
  entityField(parent,label,obj,key,domain,help,filter,cacheKey=""){this.field(parent,label,obj[key]||"",v=>obj[key]=v,{options:this.entityOpts(domain,filter,cacheKey),search:true,help});}
  objOpts(items,blank=false){return [...(blank?[{label:"Unassigned",value:""}]:[]),...items.map(x=>({label:x.name,value:x.id}))];}
  inv(e){return this.inventoryIndex?.get(e)||{};}
  area(h){return h.area_id||this.inv(h.entity_id).area_id||"";}
  floor(h){return h.floor||(h.area_id?this.data.inventory.find(e=>e.area_id===h.area_id&&e.floor_name)?.floor_name:"")||this.inv(h.entity_id).floor_name||"";}
  roomOpts(h,domain,filter){
    const area=this.area(h);if(!area)return [];
    return this.entityOpts(domain,e=>e.area_id===area&&(!filter||filter(e))).slice(1);
  }
  value(parent,label,value){const p=node("div",null,"metric");p.append(node("small",label),node("strong",value??"—"));parent.append(p);return p;}
  details(parent,title){const d=node("details");d.append(node("summary",title));parent.append(d);return d;}
  lazy(parent,title,key,builder,defaultOpen=false){
    const d=this.details(parent,title);let built=false;const body=node("div",null,"detail-content");d.append(body);
    const build=()=>{if(!built){built=true;builder(body);}};
    d.open=this.expanded.has(key)||defaultOpen;
    if(d.open)build();
    d.ontoggle=()=>{if(!d.isConnected)return;if(d.open){this.expanded.add(key);build();}else this.expanded.delete(key);};
    return d;
  }
  render(){
    const root=this.shadowRoot;root.replaceChildren();this.setAttribute("appearance",this.draft?.appearance||"ha");const style=node("style");style.textContent=`
      :host{display:block;--cm-bg:var(--primary-background-color,#eef2f6);--cm-card:var(--card-background-color,#fff);--cm-soft:var(--secondary-background-color,#f0f4f8);--cm-text:var(--primary-text-color,#23364a);--cm-muted:var(--secondary-text-color,#617386);--cm-line:var(--divider-color,#d8e2ec);--cm-accent:var(--primary-color,#0786a6);--cm-on:var(--text-primary-color,#fff);--cm-chart:var(--primary-color,#118b9b);color:var(--cm-text);background:var(--cm-bg);min-height:100vh;font:14px/1.5 system-ui,-apple-system,sans-serif}
      :host([appearance="light"]){--cm-bg:#eef3f7;--cm-card:#fff;--cm-soft:#f2f6f9;--cm-text:#1c3347;--cm-muted:#64798b;--cm-line:#dce5ec;--cm-accent:#087f96;--cm-on:#fff;--cm-chart:#0a9c9d;color-scheme:light}
      :host([appearance="dark"]){--cm-bg:#101c2b;--cm-card:#1b2b3d;--cm-soft:#23374b;--cm-text:#edf5fb;--cm-muted:#aac0d1;--cm-line:#34495e;--cm-accent:#50ceb9;--cm-on:#102631;--cm-chart:#51d6c2;color-scheme:dark}
      *{box-sizing:border-box} [hidden]{display:none!important} .wrap{max-width:1440px;margin:auto;padding:24px 28px 40px}
      header{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:0 0 20px;padding:8px 0} h1{margin:0;font-size:28px;letter-spacing:-.85px;line-height:1.2} h2{margin:0 0 7px;font-size:19px;font-weight:700;letter-spacing:-.25px} h3{margin:6px 0;font-size:16px} h4{margin:8px 0;font-size:14px}
      p{margin:7px 0 12px}.sub,.muted,small{color:var(--cm-muted)} .sub{font-size:12px}.grow{flex:1}.badge{border:1px solid var(--cm-line);border-radius:999px;background:var(--cm-soft);padding:5px 11px;font-size:12px;white-space:nowrap}
      nav{display:flex;gap:5px;overflow:auto;margin:0 0 19px;padding:5px;border-radius:12px;background:var(--cm-card);border:1px solid var(--cm-line);white-space:nowrap}
      button{cursor:pointer;border:1px solid var(--cm-line);border-radius:8px;background:var(--cm-card);color:inherit;padding:8px 13px;font:inherit;font-weight:600;transition:background .12s,border-color .12s} button:hover:not(:disabled){background:var(--cm-soft);border-color:var(--cm-accent)}
      nav button{border:0;background:transparent;white-space:nowrap} button.primary,nav .active{background:var(--cm-accent);color:var(--cm-on);border-color:transparent} button.primary:hover:not(:disabled),nav .active:hover:not(:disabled){opacity:.9;background:var(--cm-accent);color:var(--cm-on)} button:disabled{opacity:.48;cursor:default}
      button.danger{color:var(--error-color,#dc5555)}.card{border:1px solid var(--cm-line);border-radius:16px;padding:19px 21px;background:var(--cm-card);margin:14px 0;box-shadow:0 2px 8px #00000005}
      .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:12px}.grid.compact{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.kpis{margin-top:16px}.metric{display:flex;flex-direction:column;gap:3px;padding:13px 15px;background:var(--cm-soft);border-radius:11px;min-width:0}.metric-detail{font-size:11px;line-height:1.4;margin-top:auto}.metric strong{font-size:21px;line-height:1.32;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
      .kpis .metric strong{font-size:25px;letter-spacing:-.6px}.kpis+.row{margin:12px 0}.pump-grid,.room-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,310px),1fr));gap:12px;margin:15px 0}
      .pump-card,.room-card{border:1px solid var(--cm-line);border-radius:13px;padding:15px;min-width:0;background:var(--cm-card);display:flex;flex-direction:column;gap:7px}.pump-card{border-top:3px solid var(--cm-accent)}.pump-card>.row,.room-card>.row{justify-content:space-between;align-items:flex-start}.pump-card h3,.room-card h3{margin:0;overflow-wrap:anywhere}.pump-card small{overflow-wrap:anywhere}
      .connection{display:flex;justify-content:space-between;gap:10px;position:relative;padding:6px 0 6px 14px;border-left:2px solid var(--cm-line)}.connection:before{content:"";position:absolute;width:10px;height:1px;left:0;top:50%;background:var(--cm-line)}.connection small{white-space:nowrap}
      .temp-reading{display:flex;align-items:baseline;gap:7px}.temp-reading strong{font-size:39px;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:-1.7px}.room-card .metric strong{font-size:18px}.room-card .metric{padding:10px}.pill,.tag{border-radius:999px;padding:4px 9px;font-size:12px;font-weight:600;background:var(--cm-soft)}.pill{color:var(--cm-accent)}.conflict,.warning-box{background:#dc8c2520;color:var(--warning-color,#c47b13)}.warning-box{border-radius:8px;padding:9px;margin:4px 0}.status-tag{color:var(--cm-accent)}.hvac-heating{background:#ea923421;color:var(--warning-color,#c97913)}.hvac-cooling{background:#1c93e320;color:var(--info-color,#2996df)}.hvac-idle{color:var(--cm-muted)}
      .field{display:grid;align-content:start;grid-auto-rows:max-content;gap:6px;margin:9px 0;min-width:0}.field-title{font-weight:600;line-height:1.4}.field small{line-height:1.5;margin:0}.field input[type=checkbox]{justify-self:start}.field>input:not([type=checkbox]):not([type=radio]),.field>select,.field>.picker>.picker-button{height:40px;width:100%;line-height:1.4;margin:0}.field>input[type=checkbox]{margin:0}.field>.picker{align-self:start}
      input,select,textarea{font:inherit;color:inherit;background:var(--cm-card);border:1px solid var(--cm-line);border-radius:8px;padding:9px 10px;max-width:100%;min-width:0} input:focus,select:focus,button:focus-visible{outline:2px solid var(--cm-accent);outline-offset:1px}
      input[type=checkbox]{width:18px;height:18px;accent-color:var(--cm-accent);padding:0} .check{display:flex;align-items:center;gap:7px;padding:4px}.multi{margin:11px 0}.chips{display:flex;gap:7px;flex-wrap:wrap;margin:6px 0}.chip{max-width:100%;background:var(--cm-soft);border:1px solid var(--cm-line);border-radius:8px;display:flex;align-items:center;gap:4px;padding:4px 8px;font-size:13px;overflow-wrap:anywhere}.chip-remove{background:transparent;border:0;padding:0 5px;font-size:17px}
      .picker{position:relative;min-width:0;width:100%}.row>.picker{flex:1;min-width:min(220px,100%)} .picker-button{width:100%;text-align:left;text-overflow:ellipsis;overflow:hidden;white-space:nowrap;position:relative;padding-right:27px;font-weight:500}.picker-button:after{content:"▾";position:absolute;right:10px;top:50%;transform:translateY(-50%)}.picker-menu{position:relative;z-index:4;background:var(--cm-card);border:1px solid var(--cm-line);box-shadow:0 8px 16px #0002;border-radius:10px;padding:7px;margin-top:4px;display:grid;gap:5px}.picker-menu input{width:100%}.picker-results{display:grid;max-height:250px;overflow:auto}.picker-option{border:0;text-align:left;white-space:normal;font-size:13px;font-weight:400;overflow-wrap:anywhere}.picker-option[aria-selected=true]{background:var(--cm-soft);font-weight:600}
      .error,.info{padding:12px;border-radius:10px;margin:10px 0;white-space:pre-wrap}.error{color:var(--error-color,#dc5555);background:#ef444415;border:1px solid #ef444450}.info{background:#16a34a10;border:1px solid #16a34a40}
      details{border-top:1px solid var(--cm-line);padding:12px 0} summary{font-weight:650;cursor:pointer;list-style:none;display:flex;align-items:center;gap:11px;padding:3px 0;overflow-wrap:anywhere;min-width:0} summary::-webkit-details-marker{display:none} summary::marker{content:""} summary::before{content:"";display:block;flex:0 0 7px;width:7px;height:7px;box-sizing:border-box;border-right:2px solid currentColor;border-bottom:2px solid currentColor;margin:0 3px;transform:rotate(-45deg);opacity:.8} details[open]>summary{margin-bottom:6px} details[open]>summary::before{transform:rotate(45deg)}.detail-content{padding-top:4px}.row{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
      table{width:100%;border-collapse:collapse;font-size:13px}td,th{border-bottom:1px solid var(--cm-line);padding:8px;text-align:left;vertical-align:middle}th{color:var(--cm-muted);font-weight:600}td input[type=number]{width:85px} .scroll{overflow:auto}td select{min-width:130px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--cm-soft);padding:10px;border-radius:8px}.chart-grid{stroke:var(--cm-line);stroke-width:.8}.chart-text{fill:var(--cm-muted);font-size:10px}.chart-line{stroke:var(--cm-chart);stroke-width:2.4;stroke-linejoin:round;stroke-linecap:round}.chart-dot{fill:var(--cm-chart)}.analysis-controls{align-items:flex-end;gap:14px}.analysis-controls .field{min-width:190px}.analysis-controls>button{margin-bottom:9px}.activity-table td:not(:first-child),.activity-table th:not(:first-child){text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.activity-table td:nth-child(2) small{display:block;font-size:10px}.activity-scatter{width:100%;max-height:320px;display:block;margin:10px 0}.scatter-key{width:10px;height:10px;border-radius:50%;display:inline-block}.scatter-key.idle{background:#e28d36}.scatter-key.off{background:#318fca}.scatter-key.idle_off{background:#9c79cc}.scatter-point.idle{fill:#e28d36}.scatter-point.off{fill:#318fca}.scatter-point.idle_off{fill:#9c79cc}.scatter-point{opacity:.77}.chart-labels{justify-content:space-between}.energy-chart{width:100%;max-height:230px;display:block}.schedule-strip{display:flex;min-height:40px;overflow:hidden;border-radius:10px;background:var(--cm-soft);margin:12px 0}.schedule-segment{border-right:1px solid var(--cm-card);padding:7px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:color-mix(in srgb,var(--cm-accent) 12%,var(--cm-soft));font-size:12px}.settings-group{border:1px solid var(--cm-line);border-radius:12px;margin:8px 0;padding:12px}.settings-group summary{padding:5px 4px}.settings-group small{display:block}
      .sensor-device{border:1px solid var(--cm-line);border-radius:12px;padding:13px;margin:12px 0;overflow-wrap:anywhere}.sensor-channel{border-top:1px solid var(--cm-line);margin-top:12px;padding-top:8px}.sensor-metrics{grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr))}.sensor-metrics .metric strong{font-size:17px}
      @media(max-width:700px){.wrap{padding:13px}.grid{grid-template-columns:1fr}.grid.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.card{padding:14px}.metric strong{font-size:19px}.kpis .metric strong{font-size:19px}h1{font-size:24px}.pump-grid,.room-grid{grid-template-columns:1fr}.row>input[type=search]{flex:1}.schedule-segment{padding:7px 3px;font-size:10px}}
    `;root.append(style);const wrap=node("main",null,"wrap");root.append(wrap);
    const header=node("header");const head=node("div");head.append(node("h1","Climate Manager"),node("div","Local climate control · "+(this.data?"v"+this.data.version:"Loading"),"sub"));header.append(head,node("div",null,"grow"));
    this.badge=node("span",this.dirty?"Unsaved changes":this.data?"Revision "+this.data.config.revision:"","badge");header.append(this.badge);
    header.append(this.btn("Refresh",()=>{if(!this.dirty||window.confirm("Discard unsaved changes?"))this.load();}));
    this.saveBtn=this.btn("Save changes",()=>this.save(),"primary");this.saveBtn.disabled=!this.dirty||this.busy;header.append(this.saveBtn);wrap.append(header);
    if(this.error)wrap.append(node("div",this.error,"error"));if(this.notice)wrap.append(node("div",this.notice,"info"));if(!this.data||!this.draft){wrap.append(node("p","Waiting for Climate Manager…"));return;}
    const nav=node("nav");for(const t of ["Overview","Equipment","Sensors","Profiles & Schedule","Special Schedules","Settings","Simulator","Data & History","Help"]){nav.append(this.btn(t,()=>this.changeTab(t),this.tab===t?"active":""));}wrap.append(nav);
    const renderer={"Overview":"overview","Equipment":"equipment","Sensors":"sensors","Profiles & Schedule":"profiles","Special Schedules":"specials","Settings":"settings","Simulator":"simulator","Data & History":"dataPage","Help":"help"}[this.tab];this[renderer](wrap);
  }
  sensors(parent){
    const data=this.sensorData;
    const top=this.section(parent,"Sensor health","Read-only temperature and humidity monitor diagnostics, including sources not assigned to any head.");
    if(this.sensorError)top.append(node("p",this.sensorError,"error"));
    if(!data){top.append(node("p",this.sensorLoading?"Loading sensor diagnostics…":"Waiting for sensor diagnostics…","muted"),this.btn("Refresh sensors",()=>this.loadSensors()));return;}
    const devices=data.devices||[],measurements=devices.flatMap(d=>d.measurements);
    const kpis=node("div",null,"grid kpis");
    this.value(kpis,"Physical devices",devices.length);
    this.value(kpis,"Measurement channels",measurements.length);
    this.value(kpis,"Fresh channels",measurements.filter(m=>m.status==="fresh").length+" / "+measurements.length);
    this.value(kpis,"Overdue / unavailable",measurements.filter(m=>m.overdue||m.status!=="fresh").length);
    top.append(kpis);
    const opt=data.monitor_options||{};
    top.append(node("p","Monitor timeout: "+(opt.freshness_minutes??"Not configured")+" min · Local diagnostic refresh: "+(opt.refresh_seconds??"—")+" s · Report warning: "+data.warning_minutes+" min"));
    top.append(node("small","Statistics: up to 24 hours of observations since "+when(data.since)+". Report intervals are calculated only between consecutive captured reports. Freshness % is the share of observed evaluations that were usable, not continuous uptime. Statistics reset on Climate Manager restart; no historical backfill."));
    if(!data.telemetry_enabled)top.append(node("p","Telemetry disabled — new report statistics and freshness samples are paused.","warning-box"));
    const controls=node("div",null,"row");const search=node("input");search.type="search";search.placeholder="Search devices or head units";search.value=this.sensorFilter;search.setAttribute("aria-label","Search sensors");
    const issue=node("input");issue.type="checkbox";issue.checked=this.sensorOnlyIssues;const label=node("label",null,"check");label.append(issue,node("span","Needs attention only"));
    controls.append(search,label,this.btn("Refresh sensors",()=>this.loadSensors()));top.append(controls);
    const rows=node("div");top.append(rows);
    const draw=()=>{
      rows.replaceChildren();
      const fmt=(n,suffix="")=>Number.isFinite(n)?n.toFixed(1)+suffix:"—";
      const q=this.sensorFilter.toLowerCase().trim();
      const visible=devices.filter(d=>(!q||[d.name,d.model,d.firmware,...d.measurements.flatMap(m=>[m.source_entity,m.monitor_entity,...m.heads.map(h=>h.name)])].filter(Boolean).join(" ").toLowerCase().includes(q))&&(!this.sensorOnlyIssues||d.measurements.some(m=>m.overdue||m.status!=="fresh")));
      if(!visible.length){rows.append(node("p","No matching sensors.","muted"));return;}
      for(const d of visible){
        const box=node("article",null,"sensor-device");rows.append(box);
        const head=node("div",null,"row");head.append(node("h3",d.name||"Unnamed sensor"),node("span",d.model||"Unknown model","pill"),node("span","Firmware: "+(d.firmware||"—"),"muted"));box.append(head);
        const meta=node("div",null,"row");
        meta.append(node("span","Battery: "+fmt(d.battery,"%")),node("span","RSSI: "+fmt(d.rssi," dBm")),node("span","LQI: "+fmt(d.lqi)),node("span","Reporting configuration: not probed","muted"));box.append(meta);
        for(const m of d.measurements){
          const u=m.kind==="temperature"?" °F":" %";
          const line=node("div",null,"sensor-channel");box.append(line);
          const header=node("div",null,"row");header.append(node("h4",titleCase(m.kind)+(m.endpoint!=null?" · EP "+m.endpoint:"")),node("span",m.overdue?"Overdue · "+titleCase(m.status):titleCase(m.status),m.status!=="fresh"||m.overdue?"pill conflict":"pill"),node("span",m.basis==="zigbee_report"?"Actual Zigbee report":"HA state timestamp","muted"));line.append(header);
          const metrics=node("div",null,"grid sensor-metrics");
          this.value(metrics,"Measurement",fmt(m.value,u));this.value(metrics,"Report age",ageLabel(m.age_minutes));
          this.value(metrics,"Effective freshness limit",ageLabel(m.freshness_limit_minutes));this.value(metrics,"Zigbee activity",ageLabel(m.activity?.age_minutes));
          const st=m.statistics;
          this.value(metrics,"Last interval",fmt(Number.isFinite(m.interval_seconds)?m.interval_seconds/60:null," min"));this.value(metrics,"Fresh evaluations",fmt(st?.fresh_pct,"%"));
          line.append(metrics);
          const mappings=m.heads.map(h=>h.name).join(", ");
          line.append(node("p","Head units: "+(mappings||"Not assigned"),"muted"));
          this.lazy(line,"Reporting statistics & mappings","sensor:"+d.id+":"+m.kind+":"+m.endpoint+":"+m.source_entity,b=>{
            const stats=node("div",null,"grid sensor-metrics");
            for(const [label,k] of [["Average interval","average_minutes"],["Median interval","median_minutes"],["Maximum interval","max_minutes"],["P95","p95_minutes"],["P99","p99_minutes"]])this.value(stats,label,fmt(st?.[k]," min"));
            this.value(stats,"Completed intervals",st?.interval_count??"—");this.value(stats,"Late intervals",st?.late_intervals??"—");
            this.value(stats,"Reports observed",st?.observed_reports??"—");this.value(stats,"Invalid reports",st?.invalid_reports??"—");
            this.value(stats,"Monitor session reports",m.report_count??"—");this.value(stats,"Freshness samples",st?.sample_count??"—");b.append(stats);
            b.append(node("p","Last report: "+(m.last_report?when(m.last_report):"Unknown")),node("p","Physical entity: "+(m.source_entity||"Unresolved")),node("p","Monitor entity: "+(m.monitor_entity||"Not linked")));
            if(st?.sample_count)b.append(node("small","Sample coverage: "+when(st.first_sample)+" → "+when(st.last_sample)));
            for(const h of m.heads){const r=h.delivery;
              b.append(node("p",h.name+" · "+(r?titleCase(r.status)+" · Push limit "+ageLabel(r.freshness_limit_minutes)+" · Last call "+(r.last_success?when(r.last_success):"Never")+" · "+(r.action||"No action"):"Payload "+h.payload_status+" · Limit "+ageLabel(h.freshness_limit_minutes))));
              if(r?.error)b.append(node("p",r.error,"error"));
            }
          });
        }
      }
    };
    search.oninput=()=>{this.sensorFilter=search.value;draw();};issue.onchange=()=>{this.sensorOnlyIssues=issue.checked;draw();};draw();
  }
  overview(parent){
    const d=this.data,c=this.draft,committed=d.config;
    const top=this.section(parent,"Home overview","Monitor Only previews setpoint policies. Explicitly enabled sensor delivery can continue independently.");
    const metrics=node("div",null,"grid kpis");
    const active=d.status?Object.values(d.status):[];
    const room=active.filter(x=>x.room_f!=null).map(x=>x.room_f);
    const allPower=d.pumps.length&&d.pumps.every(p=>p.power_w!=null);
    this.value(metrics,"Indoor average",room.length?(room.reduce((a,b)=>a+b,0)/room.length).toFixed(1)+" °F":"—");
    this.value(metrics,"Current HVAC power",allPower?(d.pumps.reduce((a,b)=>a+b.power_w,0)/1000).toFixed(2)+" kW":"—");
    this.value(metrics,"Head units assigned",committed.heads.filter(h=>h.pump).length+" / "+committed.heads.length);
    this.value(metrics,"Controller",({monitor:"Monitor Only",managed:"Managed",paused:"Paused"})[committed.operating_mode]);
    top.append(metrics);
    const status=node("div",null,"row");status.append(node("span",c.home_options[d.home_state]||"Unknown","tag status-tag"),node("span",d.pumps.filter(p=>p.conflict).length+" pump mode conflicts","tag"),node("span",active.filter(h=>h.ramping).length+" ramping","tag"));top.append(status);
    this.field(top,"Controller operating mode",c.operating_mode,v=>c.operating_mode=v,{options:[{value:"monitor",label:"Monitor Only"},{value:"paused",label:"Paused"},{value:"managed",label:"Managed (experimental)"}],help:"Save changes to activate. Only individually enabled heads are eligible."});
    const actions=node("div",null,"row");for(const k of ["active","standby","hibernate"])actions.append(this.btn(c.home_options[k],()=>this.action("set_home_state",{home_state:k})));actions.append(this.btn("Evaluate now",()=>this.action("reconcile")));top.append(actions);
    const energy=this.section(parent,"Energy today","Five-minute samples across configured heat pumps. Missing measurements leave gaps.");
    this.energyBox=node("div");energy.append(this.energyBox);this.pumpEnergyViews=new Map();
    const pp=this.section(parent,"Outdoor heat pumps","Energy is measured today from meter intervals; indoor statistics use available current readings from assigned heads. Compressor mode is inferred; conflicts are informational only.");
    const grid=node("div",null,"pump-grid");pp.append(grid);
    if(!d.pumps.length)grid.append(node("p","Add heat pumps under Equipment.","muted"));
    for(const p of d.pumps){
      const card=node("article",null,"pump-card");const title=node("div",null,"row");title.append(node("h3",p.name),node("span",p.conflict?"Mode conflict":titleCase(p.observed_mode||"unknown"),p.conflict?"pill conflict":"pill"));card.append(title);
      if(p.conflict)card.append(node("small","Inferred prevailing mode: "+titleCase(p.observed_mode||"unknown")));
      const m=node("div",null,"grid compact");
      this.value(m,"Current power",p.power_w==null?"—":(p.power_w/1000).toFixed(2)+" kW");
      const energyMetric=this.value(m,"Energy today","—");
      const energyCoverage=node("small",null,"metric-detail");energyMetric.append(energyCoverage);
      this.pumpEnergyViews.set(p.id,{value:energyMetric.children[1],coverage:energyCoverage,configured:!!p.energy_entity});
      const temp=v=>Number.isFinite(v)?v.toFixed(1)+" °F":"—";
      this.value(m,"Average indoor",temp(p.indoor_avg_f));
      this.value(m,"Median indoor",temp(p.indoor_median_f));
      this.value(m,"Outdoor",temp(p.outdoor_f));
      const n=p.indoor_valid_count,total=p.indoor_head_count;
      this.value(m,"Indoor readings",Number.isInteger(n)&&Number.isInteger(total)?n+" / "+total:"—");
      card.append(m);
      card.append(node("small",p.outdoor_source?(titleCase(p.outdoor_source_kind)+" · "+p.outdoor_source+" · "+Math.round(p.outdoor_age_minutes)+" min ago"):"No fresh outdoor reading"));
      const connected=committed.heads.filter(h=>p.heads.includes(h.id));
      card.append(node("h4",connected.length+" connected heads"));for(const h of connected){const state=d.status[h.id]||{};const row=node("div",null,"connection");row.append(node("span",h.name),node("small",titleCase(state.hvac_action||state.mode||"unknown")));card.append(row);}
      if(!connected.length)card.append(node("small","No assigned heads. Use Equipment → Head assignments."));
      grid.append(card);
    }
    this.updateEnergy();
    const unassigned=committed.heads.filter(h=>!h.pump);if(unassigned.length)pp.append(node("p","Unassigned · "+unassigned.map(h=>h.name).join(", "),"warning-box"));
    this.energyAnalysis(parent);
    const sec=this.section(parent,"Room climate","Current room temperature, requested setpoint and final policy target.");
    const groups=new Map();for(const h of committed.heads){const f=this.floor(h)||"Unassigned floor";if(!groups.has(f))groups.set(f,[]);groups.get(f).push(h);}
    for(const [floor,heads] of groups){
      sec.append(node("h3",floor));const rows=node("div",null,"room-grid");sec.append(rows);
      for(const h of heads){
        const s=d.status[h.id]||{},x=node("article",null,"room-card");const name=node("div",null,"row");name.append(node("h3",h.name),node("span",titleCase(s.hvac_action||s.mode||"unknown"),"tag hvac-"+(s.hvac_action||"unknown")));x.append(name);
        const room=node("div",null,"temp-reading");room.append(node("strong",s.room_f==null?"—":s.room_f.toFixed(1)+"°"),node("span","Room °F","muted"));x.append(room);
        const r=node("div",null,"grid compact");this.value(r,"Setpoint",s.setpoint_f==null?"—":s.setpoint_f.toFixed(1)+"°");this.value(r,"Policy target",s.desired_f==null?"—":s.desired_f+"°");x.append(r);
        x.append(node("small",(h.enabled?"Managed head":"Preview only")+" · "+(s.reason||"Pending evaluation")),node("small",titleCase(s.runtime_status||"waiting")+" · "+(s.sensor_source||"unknown")+" sensor"));
        if(s.measurements){const m=s.measurements;
          const diag=node("div",null,"grid compact");
          this.value(diag,"Temperature report",titleCase(m.temperature.status)+(m.temperature.overdue?" / overdue":"")+" · "+ageLabel(m.temperature.age_minutes));
          this.value(diag,"Humidity",m.humidity.value==null?"—":m.humidity.value.toFixed(1)+"%");
          this.value(diag,"Humidity report",titleCase(m.humidity.status)+(m.humidity.overdue?" / overdue":"")+" · "+ageLabel(m.humidity.age_minutes));
          this.value(diag,"Temperature device activity",ageLabel(m.temperature_activity.age_minutes));
          if(m.humidity_activity.entity!==m.temperature_activity.entity)this.value(diag,"Humidity device activity",ageLabel(m.humidity_activity.age_minutes));
          x.append(diag,node("small",titleCase(m.diagnosis)+" · "+(m.temperature.basis==="zigbee_report"?"Zigbee report":"HA state timestamp (not verified radio report)")));
        }
        if(s.ramping)x.append(node("p","Ramping · next "+(s.next_f==null?"waiting":s.next_f+"°F")+" → "+(s.desired_f??"—")+"°F","warning-box"));
        if(d.runtime.overrides[h.id])x.append(node("p","Override until "+when(d.runtime.overrides[h.id].expires),"warning-box"));
        this.lazy(x,"Controls & override","overview:"+h.id,b=>{const input=node("input");input.type="number";input.setAttribute("aria-label","Override temperature for "+h.name);input.min="45";input.max="95";input.value=s.setpoint_f??70;b.append(input,this.btn("Override °F",()=>this.action("set_manual_override",{entity_id:h.entity_id,temperature_f:Number(input.value)})),this.btn("Resume schedule",()=>this.action("clear_manual_override",{entity_id:h.entity_id})));});
        rows.append(x);
      }
    }
    if(!committed.heads.length)sec.append(node("p","No configured heads. Open Equipment to add units.","muted"));
    const hs=this.section(parent,"Homecoming","Schedule the future transition to Active (Managed mode only).");hs.append(node("p","Scheduled: "+(d.runtime.homecoming?when(d.runtime.homecoming):"None")+(d.runtime.homecoming_missed?" · Last missed: "+when(d.runtime.homecoming_missed):"")));
    const input=node("input");input.type="datetime-local";input.setAttribute("aria-label","Homecoming time");hs.append(input,this.btn("Schedule",()=>{if(input.value)this.action("schedule_homecoming",{start:new Date(input.value).getTime()/1000});}),this.btn("Cancel",()=>this.action("schedule_homecoming")));
  }
  updatePumpEnergy(){
    for(const [id,view] of this.pumpEnergyViews){
      const data=this.energy?.per_pump;
      const meter=data&&Object.hasOwn(data,id)?data[id]:null;
      view.value.textContent=meter&&Number.isFinite(meter.energy_kwh)?meter.energy_kwh.toFixed(2)+" kWh":"—";
      if(!this.energy)view.coverage.textContent=this.energyError?"History unavailable":"Loading…";
      else if(!view.configured&&!meter?.known_intervals)view.coverage.textContent="No energy meter configured";
      else if(!meter)view.coverage.textContent="History unavailable";
      else if(!meter.known_intervals)view.coverage.textContent=meter.expected_intervals?"No valid intervals yet":"No elapsed intervals yet";
      else view.coverage.textContent=meter.known_intervals+" / "+meter.expected_intervals+" intervals"+(meter.known_intervals<meter.expected_intervals?" · partial":"");
    }
  }
  updateEnergy(){
    this.updatePumpEnergy();
    if(this.analysisPeriod==="today")this.updateActivityAnalysis();
    if(!this.energyBox)return;const b=this.energyBox;b.replaceChildren();const e=this.energy;
    if(!e){b.append(node("small",this.energyError?"Energy history unavailable.":"Loading energy history…"));return;}
    const line=node("div",null,"row");line.append(node("strong",e.energy_kwh==null?"—":e.energy_kwh.toFixed(2)+" kWh"),node("small",e.known_intervals+" / "+e.expected_intervals+" meter intervals available"+(e.known_intervals<e.expected_intervals?" · partial total":"")));b.append(line);
    const data=e.points||[],valid=data.filter(p=>p.power_w!=null);
    if(!valid.length){b.append(node("p","No complete power samples yet. Configure the SPAN meters and allow telemetry to collect.","muted"));return;}
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 600 126");svg.setAttribute("role","img");svg.setAttribute("aria-label","Measured total heat pump power in kW, gaps indicate missing meters");svg.classList.add("energy-chart");
    const create=(tag,attrs)=>{const e=document.createElementNS(svg.namespaceURI,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));svg.append(e);return e;};
    const max=Math.max(1000,...valid.map(p=>p.power_w));for(let j=0;j<=2;j++){const y=10+j*46;create("line",{x1:42,x2:596,y1:y,y2:y,class:"chart-grid"});const t=create("text",{x:2,y:y+4,class:"chart-text"});t.textContent=(max*(1-j/2)/1000).toFixed(1);}
    let path="",gap=true;data.forEach((p,i)=>{if(p.power_w==null){gap=true;return;}const x=42+i*554/Math.max(1,data.length-1),y=102-p.power_w/max*92;path+=(gap?"M":"L")+x+" "+y+" ";gap=false;});
    create("path",{d:path,fill:"none",class:"chart-line"});data.forEach((p,i)=>{if(p.power_w!=null&&data[i-1]?.power_w==null&&data[i+1]?.power_w==null)create("circle",{cx:42+i*554/Math.max(1,data.length-1),cy:102-p.power_w/max*92,r:3,class:"chart-dot"});});
    b.append(svg);const labels=node("div",null,"row chart-labels");labels.append(node("small",new Date(data[0].ts*1000).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"})),node("small",new Date(data.at(-1).ts*1000).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"})));b.append(labels);
  }
  energyAnalysis(parent){
    const s=this.section(parent,"Energy by reported head activity","Compare measured meter deltas against the heads’ reported activity. This does not establish actual compressor runtime or identify which component used the electricity.");
    const controls=node("div",null,"row analysis-controls");
    this.field(controls,"Period",this.analysisPeriod,v=>{this.analysisPeriod=v;this.analysisData=null;this.analysisError=false;this.analysisToken++;this.analysisLoading=false;this.updateActivityAnalysis();if(v!=="today")this.loadActivityAnalysis();},{options:[{value:"today",label:"Today"},{value:"yesterday",label:"Yesterday"},{value:"week",label:"Last 7 calendar days"}],noDirty:true});
    controls.append(this.btn("Refresh analysis",()=>{if(this.analysisPeriod==="today")this.loadEnergy();else this.loadActivityAnalysis();}));
    s.append(controls);
    this.analysisBox=node("div");s.append(this.analysisBox);
    this.updateActivityAnalysis();
  }
  async loadActivityAnalysis(){
    if(this.analysisPeriod==="today"||this.analysisLoading)return;
    const period=this.analysisPeriod,token=++this.analysisToken,rev=this.data.config.revision;
    this.analysisLoading=true;this.analysisError=false;this.updateActivityAnalysis();
    try{
      const r=await this.ws("energy_overview",{period});
      if(token===this.analysisToken&&period===this.analysisPeriod&&rev===this.data.config.revision){this.analysisData=r;this.analysisError=false;}
    }catch{if(token===this.analysisToken){this.analysisData=null;this.analysisError=true;}}
    finally{if(token===this.analysisToken){this.analysisLoading=false;if(this.tab==="Overview")this.updateActivityAnalysis();}}
  }
  updateActivityAnalysis(){
    const b=this.analysisBox;if(!b||this.tab!=="Overview")return;
    b.replaceChildren();
    const data=this.analysisPeriod==="today"?this.energy:this.analysisData;
    if(!data){b.append(node("p",this.analysisPeriod==="today"?(this.energyError?"Energy history unavailable.":"Loading history…"):(this.analysisLoading?"Loading history…":this.analysisError?"Energy history unavailable. Retry Refresh analysis.":"Select Refresh analysis to load this period."),"muted"));return;}
    if(data.start&&data.end)b.append(node("small","Home Assistant local time: "+data.start.slice(0,16).replace("T"," ")+" – "+data.end.slice(0,16).replace("T"," ")));
    const pumps=this.data.pumps||[],meters=data.per_pump||{};
    const categories=[["active","Active"],["idle","All idle"],["off","All off"],["idle_off","Idle + off"],["other","Other"],["mixed","Changed"],["unknown","Unknown"]];
    const fmt=n=>Number.isFinite(n)?n.toFixed(2):"—";
    const watts=n=>Number.isFinite(n)?Math.round(n)+" W":"—";
    if(!pumps.length){b.append(node("p","Configure heat pumps first.","muted"));return;}
    const wrap=node("div",null,"scroll");
    const t=node("table",null,"activity-table");const tr=node("tr");
    for(const h of ["Heat pump","Total kWh",...categories.map(x=>x[1]+" kWh"),"Idle share"])tr.append(node("th",h));
    t.append(tr);
    for(const p of pumps){
      const m=Object.hasOwn(meters,p.id)?meters[p.id]:{},a=m.activity||{};
      const row=node("tr"),total=node("td");total.append(node("strong",fmt(m.energy_kwh)),node("small",(m.known_intervals??0)+"/"+(m.expected_intervals??0)+" intervals"+(m.known_intervals<m.expected_intervals?" · partial":"")));
      row.append(node("td",p.name),total);
      for(const [k] of categories)row.append(node("td",fmt(a[k]?.energy_kwh)));
      row.append(node("td",Number.isFinite(m.idle_percent)?m.idle_percent.toFixed(1)+"%":"—"));t.append(row);
    }
    wrap.append(t);b.append(wrap);
    b.append(node("p","All idle = every assigned head reports idle. Idle + off = at least one idle and the rest off. Active = at least one reports heating/cooling. Other includes fan/dry or reported defrost/preheat. Changed = an observed activity transition within the interval. Unknown = insufficient data or membership changes. The share uses measured energy only; missing intervals are not zero.","muted"));
    if(!pumps.some(p=>p.id===this.analysisPump))this.analysisPump=[...pumps].sort((a,b)=>(meters[b.id]?.energy_kwh??-1)-(meters[a.id]?.energy_kwh??-1))[0].id;
    this.field(b,"Inspect heat pump",this.analysisPump,v=>{this.analysisPump=v;this.updateActivityAnalysis();},{options:this.objOpts(pumps),noDirty:true});
    const m=Object.hasOwn(meters,this.analysisPump)?meters[this.analysisPump]:{},a=m.activity||{},stats=node("div",null,"grid compact");
    this.value(stats,"Mean all-idle power",watts(a.idle?.avg_power_w));
    this.value(stats,"Mean all-off power",watts(a.off?.avg_power_w));
    this.value(stats,"Mean idle + off power",watts(a.idle_off?.avg_power_w));
    const hrs=Number.isFinite(a.idle?.seconds)&&a.idle.intervals?a.idle.seconds/3600:null;
    this.value(stats,"Observed all-idle time",hrs==null?"—":hrs.toFixed(2)+" h");
    b.append(stats);
    this.activityScatter(b,m.idle_points||[]);
  }
  activityScatter(parent,points){
    parent.append(node("h3","Idle / off power versus outdoor temperature"));
    const data=points.filter(p=>Number.isFinite(p.outdoor_f)&&Number.isFinite(p.power_w)&&["idle","off","idle_off"].includes(p.activity));
    if(!data.length){parent.append(node("p","No classified idle/off intervals with outdoor temperature yet.","muted"));return;}
    const legend=node("div",null,"row");
    for(const [k,label] of [["idle","All idle"],["off","All off"],["idle_off","Idle + off"]]){const dot=node("span",null,"scatter-key "+k);legend.append(dot,node("small",label));}
    parent.append(legend);
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 620 260");svg.setAttribute("role","img");svg.setAttribute("aria-label","Measured average interval power in watts versus outdoor temperature in Fahrenheit, grouped by reported idle/off heads");svg.classList.add("activity-scatter");
    const make=(tag,attrs,text)=>{const el=document.createElementNS(svg.namespaceURI,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));if(text!=null)el.textContent=text;svg.append(el);return el;};
    const min=Math.floor(Math.min(...data.map(x=>x.outdoor_f))/5)*5,max=Math.max(min+5,Math.ceil(Math.max(...data.map(x=>x.outdoor_f))/5)*5),peak=Math.max(100,Math.ceil(Math.max(...data.map(x=>x.power_w))/100)*100);
    const px=v=>58+(v-min)/(max-min)*548,py=v=>208-v/peak*180;
    for(let i=0;i<=4;i++){const val=peak*i/4,y=py(val),temp=min+(max-min)*i/4,x=px(temp);
      make("line",{x1:58,x2:606,y1:y,y2:y,class:"chart-grid"});
      make("text",{x:50,y:y+4,"text-anchor":"end",class:"chart-text"},Math.round(val));
      make("text",{x,y:226,"text-anchor":"middle",class:"chart-text"},temp.toFixed(1));
    }
    make("text",{x:8,y:16,class:"chart-text"},"W");
    make("text",{x:332,y:247,"text-anchor":"middle",class:"chart-text"},"Outdoor temperature (°F)");
    for(const p of data){const circle=make("circle",{cx:px(p.outdoor_f),cy:py(p.power_w),r:3.4,class:"scatter-point "+p.activity});
      const title=document.createElementNS(svg.namespaceURI,"title");title.textContent=when(p.ts)+" · "+p.outdoor_f+"°F · "+Math.round(p.power_w)+" W · "+p.activity.replaceAll("_"," ");circle.append(title);}
    parent.append(svg,node("small",data.length+" observed intervals · mean interval watts from energy deltas, not instantaneous power. Correlation does not prove heater operation."));
  }
  equipment(parent){
    const c=this.draft;
    const hp=this.section(parent,"Outdoor heat pumps","Configure SPAN meters and floor coverage; outdoor temperature is automatically resolved when no override is selected.");
    hp.append(this.btn("+ Add heat pump",()=>{const p={id:id("pump"),name:"New heat pump",floors:[],model:"",power_entity:"",energy_entity:"",outdoor_entity:""};c.pumps.push(p);this.expanded.add("pump:"+p.id);this.mark();this.render();},"primary"));
    for(const p of c.pumps){
      const n=c.heads.filter(h=>h.pump===p.id);this.lazy(hp,p.name+" · "+n.length+" heads","pump:"+p.id,d=>{
        const g=node("div",null,"grid");d.append(g);
        this.field(g,"Name",p.name,v=>p.name=v);
        this.field(g,"Model (optional)",p.model,v=>p.model=v);
        this.field(g,"Supported floors (comma separated)",(p.floors||[]).join(", "),v=>p.floors=v.split(",").map(x=>x.trim()).filter(Boolean),{help:"May serve more than one floor; descriptive only."});
        this.entityField(g,"SPAN power sensor",p,"power_entity","sensor","Instantaneous power in W or kW.",e=>["W","kW"].includes(e.unit),"power");
        this.entityField(g,"SPAN energy sensor",p,"energy_entity","sensor","Cumulative consumed energy in Wh or kWh.",e=>["Wh","kWh"].includes(e.unit),"energy");
        this.entityField(g,"Outdoor temperature override",p,"outdoor_entity","sensor","Blank = auto-discover from assigned heads, then use weather. Select an override only if needed.",e=>e.device_class==="temperature"||["°F","°C"].includes(e.unit),"temperature");
        const last=this.data.pumps.find(x=>x.id===p.id);d.append(node("small",last?.outdoor_source?"Last saved source: "+last.outdoor_source:"Outdoor source is resolved after saving assignments."));
        d.append(node("p","Connected heads: "+(n.map(h=>h.name).join(", ")||"None")));
        d.append(this.btn("Delete heat pump",()=>{if(c.heads.some(h=>h.pump===p.id)){this.error="Reassign its heads before deleting.";this.render();return;}c.pumps=c.pumps.filter(q=>q.id!==p.id);this.mark();this.render();},"danger"));
      });
    }
    const assign=this.section(parent,"Head assignments","Assign individual heads or select multiple rows for bulk mapping. The displayed relationships are the current draft; Save changes commits them.");
    this.assignmentTable(assign);
    const unit=this.section(parent,"Indoor head units","Expand a head to configure sensors, room and policy. New heads are disabled until explicitly enabled.");
    const add=node("div",null,"row");let candidate="";
    this.picker(add,"New head unit","",[{label:"Choose a climate entity",value:""},...this.entityOpts("climate").slice(1).filter(o=>!c.heads.some(h=>h.entity_id===o.value))],v=>{candidate=v;addBtn.disabled=!v;});
    const addBtn=this.btn("+ Add head",()=>{if(!candidate)return;const e=this.inv(candidate);const base=e.entity_id.replace(/^climate\./,"").replace(/_climate$/,"");const exists=x=>this.inventoryIndex.has(x)?x:"";
      const h={id:id("head"),name:e.name,entity_id:e.entity_id,profile:c.profiles[0]?.id||"",pump:"",floor:"",area_id:"",enabled:false,temperature_entity:"",humidity_entity:"",internal_entity:exists("binary_sensor."+base+"_internal_sensor"),standby_entity:exists("binary_sensor."+base+"_standby"),defrost_entity:exists("binary_sensor."+base+"_defrost"),preheat_entity:exists("binary_sensor."+base+"_preheat"),occupancy_entities:[],occupancy_approved:false,cover_entities:[],opening_entities:[],overrides:{}};
      c.heads.push(h);this.expanded.add("head:"+h.id);this.mark();this.render();
    },"primary");addBtn.disabled=true;add.append(addBtn,this.btn("Rediscover room sensors",()=>this.run(async()=>{this.accept(await this.ws("rediscover"),false);this.notice="Discovery refreshed. Your draft is retained."})));unit.append(add);
    for(const h of c.heads){
      const title=h.name+" · "+(this.floor(h)||"No floor")+" · "+(c.pumps.find(p=>p.id===h.pump)?.name||"Unassigned pump");
      this.lazy(unit,title,"head:"+h.id,d=>this.headFields(d,h));
    }
  }
  assignmentTable(parent){
    const c=this.draft;const controls=node("div",null,"row");const search=node("input");search.type="search";search.placeholder="Filter heads by name, floor, profile or pump";search.setAttribute("aria-label","Filter head assignments");search.value=this.assignmentFilter||"";
    const filter=node("select");filter.setAttribute("aria-label","Filter by assignment status");for(const [value,label] of [["all","All heads"],["unassigned","Unassigned only"],["assigned","Assigned only"]]){const op=node("option",label);op.value=value;filter.append(op);}filter.value=this.assignmentStatus||"all";
    const pump=node("select");pump.setAttribute("aria-label","Bulk heat pump");for(const o of [{value:"",label:"Choose heat pump"}, {value:"__none__",label:"Unassign"},...this.objOpts(c.pumps)]){const op=node("option",o.label);op.value=o.value;pump.append(op);}
    const apply=this.btn("Assign selected",()=>{if(!pump.value)return;let n=0;for(const h of c.heads)if(this.selectedHeads.has(h.id)){h.pump=pump.value==="__none__"?"":pump.value;n++;}this.selectedHeads.clear();this.mark();this.notice=n+" head assignments updated in draft.";this.render();},"primary");
    const count=node("span",null,"muted");controls.append(search,filter,pump,apply,count);parent.append(controls);
    const sc=node("div",null,"scroll");parent.append(sc);
    let visible=[];const update=()=>{const q=search.value.toLowerCase();visible=c.heads.filter(h=>{const p=c.pumps.find(x=>x.id===h.pump);return (filter.value==="all"||(filter.value==="assigned"?!!h.pump:!h.pump))&&[h.name,this.floor(h),p?.name,c.profiles.find(x=>x.id===h.profile)?.name].join(" ").toLowerCase().includes(q);});sc.replaceChildren();
      const t=node("table");const tr=node("tr");const td=node("th");const all=node("input");all.type="checkbox";all.setAttribute("aria-label","Select filtered heads");all.checked=visible.length>0&&visible.every(h=>this.selectedHeads.has(h.id));all.onchange=()=>{for(const h of visible)all.checked?this.selectedHeads.add(h.id):this.selectedHeads.delete(h.id);update();};td.append(all);tr.append(td,...["Head","Floor","Profile","Outdoor heat pump"].map(x=>node("th",x)));t.append(tr);
      for(const h of visible){const row=node("tr");const ck=node("input");ck.type="checkbox";ck.checked=this.selectedHeads.has(h.id);ck.setAttribute("aria-label","Select "+h.name);ck.onchange=()=>{ck.checked?this.selectedHeads.add(h.id):this.selectedHeads.delete(h.id);updateCount();all.checked=visible.every(h=>this.selectedHeads.has(h.id));};const check=node("td");check.append(ck);const cell=node("td");const sel=node("select");sel.setAttribute("aria-label","Heat pump for "+h.name);
        for(const o of this.objOpts(c.pumps,true)){const op=node("option",o.label);op.value=o.value;sel.append(op);}sel.value=h.pump||"";sel.onchange=()=>{h.pump=sel.value;this.mark();this.render();};cell.append(sel);
        row.append(check,node("td",h.name),node("td",this.floor(h)||"—"),node("td",c.profiles.find(p=>p.id===h.profile)?.name||"—"),cell);t.append(row);
      }sc.append(t);updateCount();};
    const updateCount=()=>{count.textContent=this.selectedHeads.size+" selected · "+c.heads.filter(h=>h.pump).length+" / "+c.heads.length+" assigned";apply.disabled=this.busy||!pump.value||!this.selectedHeads.size;};search.oninput=()=>{this.assignmentFilter=search.value;update();};filter.onchange=()=>{this.assignmentStatus=filter.value;update();};pump.onchange=updateCount;update();
  }
  headFields(d,h){
    const c=this.draft,g=node("div",null,"grid");d.append(g);
    this.field(g,"Name",h.name,v=>h.name=v);
    this.field(g,"Climate entity",h.entity_id,()=>{},{disabled:true,help:"Remove and re-add the head to change its climate entity safely; this prevents reusing the wrong sensor mappings."});
    this.field(g,"Profile",h.profile,v=>h.profile=v,{options:this.objOpts(c.profiles),refresh:true});
    this.field(g,"Heat pump",h.pump,v=>h.pump=v,{options:this.objOpts(c.pumps,true),refresh:true});
    const floors=[...new Set(this.data.inventory.map(e=>e.floor_name).filter(Boolean).concat(c.pumps.flatMap(p=>p.floors||[])))].sort();
    this.field(g,"Floor",h.floor,v=>h.floor=v,{options:[{value:"",label:"Home Assistant floor · "+(this.floor({...h,floor:""})||"Not assigned")},...floors.map(x=>({value:x,label:x}))],help:"Use the Home Assistant floor by default.",refresh:true});
    this.field(g,"Custom floor override",h.floor,v=>h.floor=v,{help:"Optional free-text floor name; leave blank to discover.",refresh:true});
    const areas=[...new Map(this.data.inventory.filter(e=>e.area_id).map(e=>[e.area_id,e.area])).entries()].map(([value,label])=>({value,label})).sort((a,b)=>a.label.localeCompare(b.label));
    this.field(g,"Room / area override",h.area_id,v=>h.area_id=v,{options:[{value:"",label:"Use climate entity area · "+(this.inv(h.entity_id).area||"Not assigned")},...areas],search:true,refresh:true});
    this.field(g,"Enable climate management",h.enabled,v=>h.enabled=v,{type:"checkbox",help:"Monitor Only prevents setpoint commands; separately opted-in sensor delivery may continue."});
    this.entityField(g,"Physical room temperature",h,"temperature_entity","sensor","Blank discovers source_entity_id from the mapped temperature alias.",e=>e.device_class==="temperature"||["°C","°F"].includes(e.unit),"temperature");
    this.entityField(g,"Physical room humidity",h,"humidity_entity","sensor","Blank discovers source_entity_id from the mapped humidity alias.",e=>e.device_class==="humidity","humidity");
    const relay=this.section(d,"ESPHome sensor delivery","Direct numeric push. Install the ESPHome report action and select the correct temperature source first. Master enable is in Settings; Paused stops delivery.");
    this.field(relay,"Enable sensor delivery for this head",h.sensor_push_enabled||false,v=>h.sensor_push_enabled=v,{type:"checkbox",help:"Independent of climate setpoint management. Only genuine fresh Zigbee measurements are sent."});
    for(const kind of ["temperature","humidity"]){
      const k=kind+"_push_action",actions=this.data.push_actions?.[kind]||[],selected=h[k]||"";
      const options=[{value:"",label:"Not configured"},...actions.map(value=>({value,label:value}))];
      if(selected&&!actions.includes(selected))options.push({value:selected,label:selected+" (unavailable)"});
      this.field(relay,titleCase(kind)+" report action",selected,v=>h[k]=v,{options,search:true,help:"Choose the action belonging to this head. Blank means no delivery for this measurement."});
      const r=this.data.sensor_delivery?.[h.id]?.[kind];
      if(r)relay.append(node("p",titleCase(kind)+": "+titleCase(r.status)+" · Limit "+ageLabel(r.freshness_limit_minutes)+" · Last successful call "+(r.last_success?when(r.last_success):"Never")+(r.last_value==null?"":" · "+r.last_value+" "+r.unit)+(r.error?" · "+r.error:""),"muted"));
    }
    const md=this.data.status?.[h.id]?.measurements;
    if(md){const section=this.section(d,"Resolved sensor mappings","Saved mapping. Changes to selections take effect after saving; refresh to see the monitor link.");
      for(const kind of ["temperature","humidity"]){const m=md[kind], act=md[kind+"_activity"], payload=this.data.payload_entities?.[h.id]?.[kind];
        section.append(node("h4",titleCase(kind)),node("p","Physical: "+(m.source_entity||"Not mapped")),node("p","Monitor: "+(m.monitor_entity||"Not linked")+" · "+titleCase(m.basis)),
          node("small","Status: "+titleCase(m.status)+(m.overdue?" / overdue":"")+" · Report age: "+ageLabel(m.age_minutes)+" · Device activity: "+ageLabel(act.age_minutes)),
          node("small","Last interval: "+(Number.isFinite(m.interval_seconds)?(m.interval_seconds/60).toFixed(1)+" min":"—")+" · Session reports: "+(m.report_count??"—")),
          node("p","Legacy diagnostic payload (not used by numeric push): "+(payload||"Not registered")));
      }
    }
    for(const [label,k,help] of [["Internal sensor active","internal_entity","Required to trust internal fallback."],["Standby","standby_entity","Pause control in reported standby."],["Defrost","defrost_entity","Pause setpoint writes during defrost."],["Preheat","preheat_entity","Pause setpoint writes during preheat."]])this.entityField(g,label,h,k,"binary_sensor",help);
    const area=this.area(h),areaName=this.data.inventory.find(e=>e.area_id===area)?.area;
    const room=this.section(d,"Room sensors & coverings",area?"Showing eligible sensors in "+(areaName||area)+". Existing assignments from other areas remain visible for review.":"No Home Assistant room assigned. Select a room before adding room-specific sensors.");
    this.selectMulti(room,"Approved presence sources",h.occupancy_entities||[],this.roomOpts(h,"binary_sensor",e=>["presence","occupancy","motion"].includes(e.device_class)),v=>h.occupancy_entities=v,"Discovery alone never changes occupancy policy.");
    this.field(room,"Allow selected sensors to influence policy",h.occupancy_approved,v=>h.occupancy_approved=v,{type:"checkbox"});
    const coverings=this.roomOpts(h,"cover",e=>!["garage","door","gate","damper"].includes(e.device_class));room.append(node("small","Automatically observed room coverings: "+(coverings.map(o=>o.label).join(", ")||"None")));
    this.selectMulti(room,"Additional window coverings",h.cover_entities||[],coverings,v=>h.cover_entities=v,"Room coverings are discovered automatically; manual selections are optional.");
    this.selectMulti(room,"Additional opening sensors",h.opening_entities||[],this.roomOpts(h,"binary_sensor",e=>["window","door","opening"].includes(e.device_class)),v=>h.opening_entities=v);
    this.overrides(d,h);d.append(this.btn("Remove head",()=>{if(window.confirm("Remove this management assignment? The original climate entity is unchanged.")){c.heads=c.heads.filter(x=>x.id!==h.id);this.selectedHeads.delete(h.id);this.mark();this.render();}},"danger"));
  }
  overrides(parent,obj){
    this.lazy(parent,"Inherited settings / overrides","override:"+obj.id,d=>{const keys=["ramp_enabled","ramp_threshold_f","ramp_step_f","ramp_interval_minutes","ramp_max_minutes","ramp_allow_internal","stale_minutes","humidity_stale_minutes","activity_stale_minutes","report_gap_warning_minutes","occupancy_grace_minutes","manual_duration_minutes","manual_next_schedule","manual_detection","manual_reset_expiry","sensor_push_interval_seconds","sensor_push_freshness_minutes","sensor_push_on_report"];
    for(const k of keys){
      const profile=this.draft.profiles.find(p=>p.id===obj.profile);const inherited=profile?.overrides?.[k]??this.draft.settings[k];const set=Object.hasOwn(obj.overrides||{},k);const row=node("div",null,"row");
      this.field(row,SETTINGS[k][0]+" · "+(set?"Override":"Inherited"),set?obj.overrides[k]:inherited,v=>{obj.overrides??={};obj.overrides[k]=v;},{type:typeof inherited==="boolean"?"checkbox":"number",step:"any",help:SETTINGS[k][1],refresh:true});
      if(set)row.append(this.btn("Reset",()=>{delete obj.overrides[k];this.mark();this.render();}));d.append(row);
    }});
  }
  tempTable(parent,p,periods,away){
    const sc=node("div",null,"scroll");const t=node("table");const top=node("tr");for(const x of ["Schedule","Heat °F","Cool °F"])top.append(node("th",x));t.append(top);
    const rows=[...periods,...(away?[{id:"standby",name:"Standby"},{id:"hibernate",name:"Hibernate"}]:[])];for(const per of rows){
      const tr=node("tr");tr.append(node("td",per.name));for(const m of ["heat","cool"]){const td=node("td");const n=node("input");n.type="number";n.min="45";n.max="95";n.step=".5";n.value=p[m][per.id];n.addEventListener("change",()=>{p[m][per.id]=Number(n.value);this.mark()});td.append(n);tr.append(td);}t.append(tr);
    }sc.append(t);parent.append(sc);
  }
  profiles(parent){
    const c=this.draft;const s=this.section(parent,"Daily schedule","The period with the latest start applies, wrapping through midnight. This pilot supports a common daily schedule; day-type/date exceptions follow later.");
    const strip=node("div",null,"schedule-strip");const toMin=x=>{const [h,m]=x.split(":").map(Number);return h*60+m;};const periods=c.periods.slice().sort((a,b)=>a.start.localeCompare(b.start));if(periods.length){
      const starts=[{...periods.at(-1),start:"00:00"},...periods].filter((p,i)=>i===0||p.start!=="00:00"||periods[0].start==="00:00"&&i===1);
      for(let i=0;i<starts.length;i++){const a=starts[i],end=i+1<starts.length?toMin(starts[i+1].start):1440,minutes=end-toMin(a.start);if(minutes<=0)continue;const seg=node("div",a.start+" "+a.name,"schedule-segment");seg.style.flex=String(minutes);seg.title=a.name+" · "+a.start+" – "+(starts[i+1]?.start||"24:00");strip.append(seg);}
    }s.append(strip);
    for(const p of c.periods){const r=node("div",null,"row");this.field(r,"Period",p.name,v=>p.name=v,{refresh:true});this.field(r,"Start",p.start,v=>p.start=v,{type:"time",refresh:true});r.append(this.btn("Delete",()=>{if(c.periods.length===1)return;for(const x of [...c.profiles,...c.specials]){delete x.heat[p.id];delete x.cool[p.id];if(x.occupancy)x.occupancy.periods=x.occupancy.periods.filter(y=>y!==p.id);}c.periods=c.periods.filter(x=>x.id!==p.id);this.mark();this.render();},"danger"));s.append(r);}
    s.append(this.btn("Add schedule period",()=>{const p={id:id("period"),name:"New period",start:"12:00"};c.periods.push(p);for(const x of [...c.profiles,...c.specials]){x.heat[p.id]=70;x.cool[p.id]=75;}this.mark();this.render();}));
    const profiles=this.section(parent,"Climate profiles","All temperatures are stored in °F, converted to Home Assistant's configured unit for commands.");
    profiles.append(this.btn("New profile",()=>{const p={id:id("profile"),name:"New profile",heat:{},cool:{},occupancy:{enabled:false,periods:[],heat:70,cool:75},overrides:{}};for(const k of [...c.periods.map(x=>x.id),"standby","hibernate"]){p.heat[k]=k==="hibernate"?60:68;p.cool[k]=k==="hibernate"?85:75;}c.profiles.push(p);this.mark();this.render();}));
    for(const p of c.profiles){this.lazy(profiles,p.name,"profile:"+p.id,d=>{this.field(d,"Name",p.name,v=>p.name=v);this.tempTable(d,p,c.periods,true);
      this.field(d,"Occupancy comfort",p.occupancy.enabled,v=>p.occupancy.enabled=v,{type:"checkbox"});
      this.selectMulti(d,"Eligible occupied periods",p.occupancy.periods,c.periods.map(x=>({label:x.name,value:x.id})),v=>p.occupancy.periods=v);
      const g=node("div",null,"grid");this.field(g,"Occupied heating °F",p.occupancy.heat,v=>p.occupancy.heat=v,{type:"number",min:45,max:95});this.field(g,"Occupied cooling °F",p.occupancy.cool,v=>p.occupancy.cool=v,{type:"number",min:45,max:95});d.append(g);
      this.overrides(d,p);const actions=node("div",null,"row");actions.append(this.btn("Duplicate",()=>{const np=clone(p);np.id=id("profile");np.name=p.name+" copy";c.profiles.push(np);this.mark();this.render();}),this.btn("Delete",()=>{if(c.heads.some(h=>h.profile===p.id)||c.specials.some(x=>x.profiles.includes(p.id))){this.error="Reassign heads and Special Schedules before deleting this profile.";this.render();return;}c.profiles=c.profiles.filter(x=>x.id!==p.id);this.mark();this.render();},"danger"));d.append(actions);});
    }
  }
  specials(parent){
    const c=this.draft;const s=this.section(parent,"Special Schedules","Highest priority wins; equal priority uses stable ID order. Eligibility is checked against Home State.");
    s.append(this.btn("New Special Schedule",()=>{const p={id:id("special"),name:"New Special Schedule",profiles:c.profiles.length?[c.profiles[0].id]:[],states:["active"],priority:50,default_minutes:360,heat:{},cool:{}};for(const a of c.periods){p.heat[a.id]=70;p.cool[a.id]=74;}c.specials.push(p);this.mark();this.render();}));
    for(const p of c.specials){
      this.lazy(s,p.name,"special:"+p.id,d=>{const run=this.data.runtime.specials[p.id];
      d.append(node("p",run?"Enabled · expires "+when(run.end):"Inactive","muted"));
      this.field(d,"Name",p.name,v=>p.name=v);
      this.selectMulti(d,"Affected climate profiles",p.profiles,c.profiles.map(x=>({label:x.name,value:x.id})),v=>p.profiles=v);
      this.selectMulti(d,"Eligible Home States",p.states,Object.entries(c.home_options).map(([value,label])=>({value,label})),v=>p.states=v);
      const gr=node("div",null,"grid");this.field(gr,"Priority",p.priority,v=>p.priority=v,{type:"number",min:0,max:1000,help:"Highest eligible priority wins."});this.field(gr,"Default minutes",p.default_minutes,v=>p.default_minutes=v,{type:"number",min:0,help:"0 means no expiry."});d.append(gr);
      this.tempTable(d,p,c.periods,false);
      const row=node("div",null,"row");const duration=node("input");duration.type="number";duration.value=p.default_minutes;duration.min="0";duration.title="Activation duration in minutes";
      row.append(duration,this.btn("Activate",()=>this.action("activate_special_schedule",{special_id:p.id,duration_minutes:Number(duration.value)})),this.btn("Deactivate",()=>this.action("deactivate_special_schedule",{special_id:p.id})),this.btn("Duplicate",()=>{const q=clone(p);q.id=id("special");q.name=p.name+" copy";c.specials.push(q);this.mark();this.render();}),this.btn("Delete",()=>{c.specials=c.specials.filter(x=>x.id!==p.id);this.mark();this.render();},"danger"));d.append(row);});
    }
  }
  settings(parent){
    const c=this.draft;const hs=this.section(parent,"General","Home State source, appearance and sidebar navigation.");
    const g=node("div",null,"grid");hs.append(g);this.entityField(g,"Home State helper",c,"home_state_entity","input_select","Blank uses the integration's local Home State.");
    this.field(g,"Appearance",c.appearance||"ha",v=>{c.appearance=v;this.setAttribute("appearance",v);},{options:[{value:"ha",label:"Follow Home Assistant"},{value:"light",label:"Light"},{value:"dark",label:"Dark"}],help:"Applies immediately; save to persist."});
    for(const k of ["active","standby","hibernate"])this.field(g,titleCase(k)+" option",c.home_options[k],v=>c.home_options[k]=v);
    this.field(g,"Sidebar title",c.sidebar_title,v=>c.sidebar_title=v,{help:"Takes effect after restart."});this.field(g,"Sidebar icon",c.sidebar_icon,v=>c.sidebar_icon=v,{help:"MDI icon name; restart required."});
    const env=this.section(parent,"Environment & ventilation","Read-only observations for analysis. No direct circuit or ventilation control.");
    this.lazy(env,"Weather & solar","settings:weather",d=>{
      this.entityField(d,"Weather entity",c,"weather_entity","weather","Weather observations and outdoor-temperature fallback.");
      this.selectMulti(d,"Environment & solar sensors",c.environment_entities,this.entityOpts("sensor").slice(1),v=>c.environment_entities=v,"Add outdoor humidity, wind, solar production or other useful environment measurements.");
    });
    this.lazy(env,"ERV telemetry","settings:erv",d=>this.selectMulti(d,"ERV telemetry entities",c.erv_entities,this.data.inventory.filter(e=>["sensor","binary_sensor","fan","select","switch"].includes(e.domain)).map(x=>({value:x.entity_id,label:x.name+" · "+x.entity_id})),v=>c.erv_entities=v,"Read only; add relevant ERV temperature, humidity, fan or state measurements."));
    const section=this.section(parent,"Controller settings","Choose a category. Global defaults can be overridden by eligible profile and head settings.");
    const search=node("input");search.type="search";search.placeholder="Search settings";search.setAttribute("aria-label","Search settings");section.append(search);const groups=node("div");section.append(groups);
    const build=(query="")=>{groups.replaceChildren();const q=query.trim().toLowerCase();for(const [title,desc,keys] of SETTINGS_GROUPS){
      const match=keys.filter(k=>!q||(title+" "+SETTINGS[k].join(" ")).toLowerCase().includes(q));if(!match.length)continue;
      const d=this.lazy(groups,title+" · "+match.length+(match.length===1?" setting":" settings"),"settings:"+title,body=>{
        body.append(node("p",desc,"muted"));const grid=node("div",null,"grid");body.append(grid);
        for(const k of match){const [label,help]=SETTINGS[k],v=c.settings[k];const item=node("div");this.field(item,label,v,n=>c.settings[k]=n,{type:typeof v==="boolean"?"checkbox":"number",step:"any",help,disabled:["notification_enabled","adaptive_recovery_enabled","demand_management_enabled"].includes(k)});grid.append(item);}
      },!!q);d.classList.add("settings-group");
    }};search.oninput=()=>build(search.value);build();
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
    const b=this.section(parent,"Configuration backup","Download a private backup or review an import before applying it to your draft.");
    b.append(this.btn("Download configuration",()=>{const u=URL.createObjectURL(new Blob([JSON.stringify(this.draft,null,2)],{type:"application/json"}));const a=node("a");a.href=u;a.download="climate-manager-configuration.json";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}));
    const inp=node("input");inp.type="file";inp.accept=".json,application/json";inp.hidden=true;
    const preview=node("div");b.append(this.btn("Import configuration",()=>inp.click(),"primary"),inp,preview);
    let incoming=null,mode="merge",filename="";
    const show=()=>{preview.replaceChildren();if(!incoming)return;preview.append(node("h3","Import preview · "+filename));
      const modeGroup=node("div",null,"row");for(const [v,label] of [["merge","Merge — keep existing records"],["replace","Replace entire configuration"]]){const a=node("label",null,"check"),r=node("input");r.type="radio";r.name="cm-import";r.checked=v===mode;r.onchange=()=>{mode=v;show();};a.append(r,node("span",label));modeGroup.append(a);}preview.append(modeGroup);
      const plan=mode==="merge"?mergeConfig(this.draft,incoming):{config:clone(incoming),notes:["All existing configuration records and settings will be replaced. Your telemetry is retained."]};
      preview.append(node("p",mode==="merge"?"Matching records, schedules and global settings stay unchanged. Compatible missing records are added.":"The imported configuration becomes the new draft.","muted"));
      for(const n of plan.notes)preview.append(node("p",n));const metrics=node("div",null,"grid compact");for(const k of ["heads","pumps","profiles","specials"])this.value(metrics,titleCase(k),this.draft[k].length+" → "+plan.config[k].length);preview.append(metrics);
      preview.append(this.btn("Apply to draft",()=>{plan.config.revision=this.data.config.revision;plan.config.operating_mode="monitor";this.draft=plan.config;this.mark();this.notice="Imported into draft in Monitor Only. Review and Save changes.";this.render();},"primary"),this.btn("Cancel",()=>{incoming=null;inp.value="";show();}));
    };
    inp.onchange=async()=>{try{if(!inp.files.length)return;const f=inp.files[0];if(f.size>2000000)throw Error("Configuration file is too large");const draft=JSON.parse(await f.text());if(draft.schema!==1||!["heads","pumps","profiles","specials","periods"].every(k=>Array.isArray(draft[k]))||!draft.settings)throw Error("Unsupported configuration format");draft.settings.humidity_stale_minutes??=120;draft.settings.activity_stale_minutes??=90;draft.settings.report_gap_warning_minutes??=61;draft.settings.sensor_push_master=false;draft.settings.sensor_push_interval_seconds??=60;draft.settings.sensor_push_freshness_minutes??=75;draft.settings.sensor_push_on_report??=true;incoming=draft;filename=f.name;show();}catch(e){preview.replaceChildren(node("div",e.message,"error"));}};
    for(const h of [...this.data.history].reverse()){const row=node("div",null,"row");row.append(node("span","Revision "+h.revision+" · "+when(h.saved_at)),this.btn("Restore in Monitor Only",()=>{if(this.dirty){this.error="Save or discard the draft first.";this.render();return;}if(window.confirm("Restore this configuration revision in Monitor Only?"))this.run(async()=>{this.data=await this.ws("restore",{revision:h.revision,current_revision:this.data.config.revision});this.draft=clone(this.data.config);this.dirty=false;this.notice="Revision restored."});}));b.append(row);}
    const hist=this.section(parent,"Decision history","Recent recorded decisions; flushed at each five-minute telemetry interval.");
    hist.append(this.btn("Load last 7 days",()=>this.run(async()=>{this.history=(await this.ws("history",{days:7})).decisions;})));
    for(const h of this.history){const row=node("div",null,"card");row.append(node("strong",(h.name||h.head)+" · "+when(h.ts)),node("p",(h.desired_f??"—")+"°F · "+h.reason+" · "+h.runtime_status));hist.append(row);}
  }
  help(parent){
    const s=this.section(parent,"Commissioning checklist","Commissioning release. Stay in Monitor Only until the policy decisions and actual equipment metadata have been reviewed.");
    for(const x of ["Configure each outdoor heat pump and SPAN sensors.","Add head entities, assign profiles/floors/pumps and verify physical temperature sensors.","Import your private policy JSON or edit the starter schedules.","Observe Monitor Only across a complete daily cycle.","Enable one head only; disable competing setpoint automations before Managed.","Verify setpoint rounding, manual override behavior, startup and missing-data behavior."])s.append(node("p","• "+x));
    const g=this.section(parent,"Glossary","All temperatures in policy configuration are °F, independent of Home Assistant display units.");
    for(const [a,b] of [["Home State","Active, Standby or Hibernate; chooses the normal policy."],["Profile","Reusable heating/cooling schedule and comfort settings."],["Special Schedule","Temporary eligible policy with start, expiry and priority."],["Desired temperature","Policy-resolved final target before equipment-specific rounding."],["Setpoint","Temperature currently requested of the head unit."],["Recovery","Incremental setpoint transition that increases demand."],["Monitor Only","No setpoint commands; preview policies and collect history. Explicit sensor delivery is independently enabled."],["Managed","Writes setpoints on configured, enabled heat/cool heads; never changes modes/power."],["Paused","No automatic setpoint or sensor delivery commands; telemetry continues if enabled."]])g.append(node("h4",a),node("p",b));
    const r=this.section(parent,"Release boundaries","Direct outdoor mode prioritization, Decluttering Card Plus floor cards, alert delivery, adaptive recovery, demand management, thermal modeling, calendar integration and advanced analytics are later milestones. The current UI and API require administrator access.");r.append(node("p","No custom ESPHome modifications required. Climate Sensor Mapping stays separate."));
  }
}
if(!customElements.get("climate-manager-panel"))customElements.define("climate-manager-panel",ClimateManagerPanel);
