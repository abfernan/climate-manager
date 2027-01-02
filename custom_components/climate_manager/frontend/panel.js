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
  evaluation_seconds:["Evaluation interval (seconds)","Checks policies, occupancy, expiry and sensor freshness. Normal policy evaluation cadence; queued eligible writes are reconsidered at their spacing deadline."],
  startup_grace_seconds:["Startup/configuration grace (seconds)","No automatic HVAC setpoint writes during the grace period. Opted-in sensor delivery is separate."],
  command_spacing_seconds:["Group command spacing (seconds)","Minimum time between writes; At most one head receives a command per dispatch; no stale command queue."],
  confirmation_tolerance_f:["Setpoint confirmation tolerance (°F)","Accept a changed reported setpoint within this absolute difference of the actual rounded command. An unchanged old setpoint does not count as confirmation. Does not change the write deadband."],
  confirmation_timeout_seconds:["Confirmation timeout (seconds)","Wait for the climate entity to report the requested setpoint before declaring an attempt unconfirmed."],
  command_retry_count:["Retries per batch","Additional attempts after the initial request; 0 disables these retries."],
  command_retry_seconds:["Retry delay (seconds)","Earliest retry after timeout or service failure; per-head and group spacing also apply."],
  command_cooldown_minutes:["Failure cooldown (minutes)","Rest after exhausting a batch before another bounded retry batch."],
  command_cooldown_retries:["Additional retry batches","Number of post-cooldown batches; after exhaustion, hold until explicit retry or a late confirmation."],
  per_head_spacing_seconds:["Per-head command spacing (seconds)","Minimum time between writes to the same head, including retries."],
  manual_echo_minutes:["Manual override echo guard (minutes)","Suppress inferred overrides around controller writes; uncertain pending/failed commands never create inferred overrides."],
  ramp_strategy:["Advance recovery when","Choose interval elapsed, intermediate temperature reached, either trigger, or both. The maximum recovery limit still applies with a fresh reading."],
  ramp_reached_tolerance_f:["Intermediate reached tolerance (°F)","Heating: room ≥ intermediate setpoint minus tolerance; cooling: room ≤ setpoint plus tolerance."],
  compressor_running_w:["Running threshold (W)","Observed electrical power below this is classified as low/standby draw, not proof that the compressor is off."],
  compressor_low_w:["Low-power boundary (W)","Measured draw between running and this boundary is classified as low load."],
  compressor_high_w:["High-power boundary (W)","Measured draw at or above this is classified as high load. Informational only."],
  demand_reference_f:["Demand index reference (°F)","Per-head relative demand proxy is max(0, temperature deficit) divided by this value, capped at 1. Not Mitsubishi's actual demand signal."],
  manual_detection:["Detect manual setpoint changes","Changes separated from recent controller commands can become temporary overrides. Detection is conservative and not perfect."],
  manual_duration_minutes:["Manual override duration (minutes)","0 means until cancelled. Overrides are effective only in Active."],
  manual_next_schedule:["End at next schedule boundary","The earlier of duration and next local schedule boundary wins."],
  manual_cancel_on_away:["Cancel overrides on Standby/Hibernate","Otherwise overrides are suppressed while away."],
  manual_reset_expiry:["Reset duration on subsequent manual change","When disabled, another detected manual change retains the existing expiry. An explicit override always sets a new expiry."],
  ramp_enabled:["Gradual recovery","Increase heating or cooling demand gradually. Demand reductions apply immediately."],
  ramp_threshold_f:["Ramp threshold (°F)","Large increases above this threshold are eligible for gradual recovery."],
  ramp_step_f:["Ramp step (°F)","Nominal setpoint increment from the measured room temperature/current setpoint."],
  ramp_interval_minutes:["Recovery interval (minutes)","Time-based advance is measured from acknowledgement of the previous step. Other advancement strategies may also require reaching the intermediate temperature. No catch-up after downtime."],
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
  ["Gradual recovery","Configure demand-increasing temperature transitions.",["ramp_enabled","ramp_threshold_f","ramp_step_f","ramp_interval_minutes","ramp_strategy","ramp_reached_tolerance_f","ramp_max_minutes","ramp_on_schedule","ramp_on_occupancy","ramp_on_special","ramp_on_home_state"]],
  ["Manual overrides","Choose when control returns to the schedule.",["manual_detection","manual_duration_minutes","manual_next_schedule","manual_cancel_on_away","manual_reset_expiry","manual_echo_minutes"]],
  ["Occupancy","Comfort after detected presence.",["occupancy_grace_minutes"]],
  ["Safeguards","Freshness and equipment command limits.",["stale_minutes","humidity_stale_minutes","activity_stale_minutes","report_gap_warning_minutes","ramp_allow_internal","meter_stale_minutes","startup_grace_seconds","command_spacing_seconds"]],
  ["Command confirmation & retries","Controls acknowledgement, spacing and bounded recovery from failed commands.",["confirmation_tolerance_f","confirmation_timeout_seconds","command_retry_count","command_retry_seconds","command_cooldown_minutes","command_cooldown_retries","per_head_spacing_seconds"]],
  ["Power & demand analytics","Read-only classification; never controls compressor power.",["compressor_running_w","compressor_low_w","compressor_high_w","demand_reference_f"]],
  ["ESPHome sensor delivery","Opt-in numeric temperature/humidity push; separate from climate policy.",["sensor_push_master","sensor_push_interval_seconds","sensor_push_freshness_minutes","sensor_push_on_report"]],
  ["Data collection","Choose which read-only observations are retained.",["telemetry_enabled","occupancy_telemetry","weather_telemetry","cover_telemetry","energy_telemetry","erv_telemetry"]],
  ["Data retention & storage","Set the database budget and retention windows.",["retention_5m_days","retention_hourly_days","retention_events_days","storage_limit_mb"]],
  ["Advanced","Controller evaluation and registry discovery.",["evaluation_seconds","discovery_hours"]],
  ["Future optimization & notifications","Reserved settings; not active in this release.",["adaptive_recovery_enabled","demand_management_enabled","notification_enabled"]]
];
const RAMP_OPTIONS=[{value:"time",label:"Interval elapsed"},{value:"temperature",label:"Intermediate temperature reached"},{value:"either",label:"Either trigger"},{value:"both",label:"Both triggers"}];
const fmtF=v=>Number.isFinite(v)?v.toFixed(1)+"°F":"—";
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
      out[key].push(key==="heads"?{...clone(item),sensor_push_enabled:false,legacy_aliases:false}:clone(item));n++;
    }
    notes.push(titleCase(key)+": "+n+" added, "+retained+" matching records kept"+(skipped?", "+skipped+" skipped (incompatible references)":""));
  }
  for(const key of ["environment_entities","erv_entities"])out[key]=[...new Set([...(out[key]||[]),...(incoming[key]||[])])];
  out.operating_mode="monitor";return {config:out,notes};
}
const GUIDE_CONFIG=()=>({"schema":1,"revision":12,"operating_mode":"managed","home_state":"active","home_state_entity":"input_select.example_home_state","home_options":{"active":"Active","standby":"Standby","hibernate":"Hibernate"},"sidebar_title":"Climate Manager","sidebar_icon":"mdi:thermometer-auto","appearance":"ha","periods":[{"id":"wakeup","name":"Wakeup","start":"06:00"},{"id":"daytime","name":"Daytime","start":"09:00"},{"id":"evening","name":"Evening","start":"17:00"},{"id":"sleep","name":"Sleep","start":"20:00"}],"profiles":[{"id":"living_area","name":"Living Area","heat":{"wakeup":72,"daytime":72,"evening":70,"sleep":66,"standby":65,"hibernate":60},"cool":{"wakeup":75,"daytime":76,"evening":75,"sleep":76,"standby":80,"hibernate":85},"occupancy":{"enabled":false,"periods":["daytime"],"heat":70,"cool":74},"overrides":{"ramp_interval_minutes":20}},{"id":"guest_bedroom","name":"Guest Bedroom","heat":{"wakeup":68,"daytime":68,"evening":70,"sleep":66,"standby":65,"hibernate":60},"cool":{"wakeup":76,"daytime":76,"evening":75,"sleep":74,"standby":80,"hibernate":85},"occupancy":{"enabled":true,"periods":["daytime"],"heat":70,"cool":74},"overrides":{}}],"specials":[{"id":"guests_staying","name":"Guests Staying","profiles":["living_area","guest_bedroom"],"states":["active"],"priority":50,"default_minutes":180,"heat":{"wakeup":72,"daytime":72,"evening":72,"sleep":72},"cool":{"wakeup":74,"daytime":72,"evening":72,"sleep":70}},{"id":"arrival","name":"Homecoming comfort","profiles":["living_area"],"states":["active"],"priority":80,"default_minutes":120,"heat":{"wakeup":72,"daytime":72,"evening":72,"sleep":72},"cool":{"wakeup":74,"daytime":74,"evening":74,"sleep":74}},{"id":"away","name":"Away guest comfort","profiles":["living_area"],"states":["standby"],"priority":70,"default_minutes":120,"heat":{"wakeup":72,"daytime":72,"evening":72,"sleep":72},"cool":{"wakeup":74,"daytime":74,"evening":74,"sleep":74}},{"id":"movie","name":"Movie night","profiles":["living_area"],"states":["active"],"priority":50,"default_minutes":120,"heat":{"wakeup":72,"daytime":72,"evening":72,"sleep":72},"cool":{"wakeup":74,"daytime":74,"evening":74,"sleep":74}}],"pumps":[{"id":"example_pump","name":"Example heat pump","model":"Multi-zone inverter","floors":["Main floor"],"power_entity":"sensor.example_pump_power","energy_entity":"sensor.example_pump_energy","outdoor_entity":""}],"heads":[{"id":"living","name":"Example living room","entity_id":"climate.example_living","profile":"living_area","pump":"example_pump","floor":"Main floor","area_id":"living","enabled":true,"temperature_entity":"sensor.example_living_temperature","humidity_entity":"sensor.example_living_humidity","temperature_push_action":"auto","humidity_push_action":"auto","legacy_aliases":false,"sensor_push_enabled":true,"internal_entity":"binary_sensor.example_living_internal","standby_entity":"binary_sensor.example_living_standby","defrost_entity":"binary_sensor.example_living_defrost","preheat_entity":"binary_sensor.example_living_preheat","occupancy_entities":["binary_sensor.example_living_presence"],"occupancy_approved":true,"cover_entities":[],"opening_entities":[],"overrides":{"confirmation_tolerance_f":0.6},"rated_heat_btu_h":12000,"rated_cool_btu_h":12000},{"id":"guest","name":"Example guest room","entity_id":"climate.example_guest","profile":"guest_bedroom","pump":"example_pump","floor":"Main floor","area_id":"guest","enabled":true,"temperature_entity":"sensor.example_guest_temperature","humidity_entity":"sensor.example_guest_humidity","temperature_push_action":"auto","humidity_push_action":"auto","legacy_aliases":false,"sensor_push_enabled":true,"internal_entity":"binary_sensor.example_guest_internal","standby_entity":"binary_sensor.example_guest_standby","defrost_entity":"binary_sensor.example_guest_defrost","preheat_entity":"binary_sensor.example_guest_preheat","occupancy_entities":["binary_sensor.example_guest_presence"],"occupancy_approved":true,"cover_entities":[],"opening_entities":[],"overrides":{}}],"weather_entity":"","environment_entities":[],"erv_entities":[],"settings":{"evaluation_seconds":30,"startup_grace_seconds":90,"command_spacing_seconds":6,"confirmation_tolerance_f":0.6,"confirmation_timeout_seconds":120,"command_retry_count":2,"command_retry_seconds":30,"command_cooldown_minutes":15,"command_cooldown_retries":1,"per_head_spacing_seconds":300,"manual_echo_minutes":10,"manual_detection":true,"manual_duration_minutes":120,"manual_next_schedule":false,"manual_cancel_on_away":true,"manual_reset_expiry":true,"ramp_enabled":true,"ramp_threshold_f":3,"ramp_step_f":2,"ramp_interval_minutes":30,"ramp_max_minutes":240,"ramp_allow_internal":true,"ramp_strategy":"time","ramp_reached_tolerance_f":0.5,"demand_reference_f":4,"compressor_running_w":200,"compressor_low_w":800,"compressor_high_w":2000,"ramp_on_schedule":true,"ramp_on_occupancy":true,"ramp_on_special":true,"ramp_on_home_state":true,"stale_minutes":120,"humidity_stale_minutes":120,"activity_stale_minutes":90,"report_gap_warning_minutes":61,"occupancy_grace_minutes":30,"meter_stale_minutes":30,"sensor_push_master":true,"sensor_push_interval_seconds":60,"sensor_push_freshness_minutes":75,"sensor_push_on_report":true,"telemetry_enabled":true,"occupancy_telemetry":true,"weather_telemetry":true,"cover_telemetry":true,"energy_telemetry":true,"erv_telemetry":true,"retention_5m_days":90,"retention_hourly_days":730,"retention_events_days":90,"storage_limit_mb":1024,"discovery_hours":24,"notification_enabled":false,"adaptive_recovery_enabled":false,"demand_management_enabled":false}});
// The Help examples use synthetic, isolated data; never read live entity state.
function guideFixture(){
  const c=GUIDE_CONFIG(),now=Math.floor(Date.now()/1000),inventory=[];
  const entity=(entity_id,name,domain,area_id="",device_class="",unit="")=>inventory.push({entity_id,name,domain,area_id,area:area_id==="living"?"Example living room":area_id==="guest"?"Example guest room":"",floor_name:area_id?"Main floor":"",device_class,unit});
  const measurements={},links={},delivery={},legacy={},resolved={},status={},devices=[];
  for(const [i,h] of c.heads.entries()){
    const k=h.id,base="example_"+k,t=66.4+i*0.8,hum=43.2+i;
    entity(h.entity_id,h.name,"climate",k);
    entity(h.temperature_entity,"Room temperature","sensor",k,"temperature","°F");
    entity(h.humidity_entity,"Room humidity","sensor",k,"humidity","%");
    for(const kind of ["internal","standby","defrost","preheat","presence"])entity("binary_sensor."+base+"_"+kind,kind==="presence"?"Room presence":titleCase(kind),"binary_sensor",k,kind==="presence"?"occupancy":"");
    entity("cover."+base+"_shade","Window shade","cover",k,"shade");entity("binary_sensor."+base+"_window","Window contact","binary_sensor",k,"window");
    const stats={average_minutes:24,median_minutes:20,max_minutes:58,p95_minutes:51,p99_minutes:57,interval_count:22,late_intervals:1,observed_reports:23,invalid_reports:0,sample_count:240,fresh_pct:97.5,first_sample:now-72000,last_sample:now-30};
    const m=(kind,value,age,overdue=false)=>({kind,value,age_minutes:age,status:"fresh",overdue,basis:"zigbee_report",endpoint:1,source_entity:h[kind+"_entity"],monitor_entity:"sensor."+base+"_"+kind+"_report",freshness_limit_minutes:120,interval_seconds:1440,report_count:23,last_report:now-age*60,activity:{age_minutes:4},statistics:{...stats},heads:[{name:h.name,payload_status:"fresh",freshness_limit_minutes:120}]});
    const temp=m("temperature",t,12.3),humidity=m("humidity",hum,i?68.4:25.6,!!i);
    const act={entity:"sensor."+base+"_activity",age_minutes:4};
    measurements[k]={temperature:temp,humidity,temperature_activity:act,humidity_activity:act,diagnosis:i?"humidity_missing_device_active":"measurements_fresh"};
    resolved[k]={temperature:temp,humidity};
    links[k]={node:base,available:{temperature:true,humidity:true},expected:{temperature:"esphome."+base+"_report_temperature",humidity:"esphome."+base+"_report_humidity"},selector:{selected:"API-based Room Temperature",options:["Internal","Room Temperature","API-based Room Temperature"]},internal:"off"};
    delivery[k]={temperature:{status:"delivering",freshness_limit_minutes:75,last_success:now-25,last_value:19.11,unit:"°C",action:links[k].expected.temperature},humidity:{status:"delivering",freshness_limit_minutes:75,last_success:now-25,last_value:hum,unit:"%",action:links[k].expected.humidity}};
    legacy[k]={temperature:{alias:"sensor."+base+"_ac_remote_temperature",legacy_source:h.temperature_entity,claim:"conflict",live_state:t},humidity:{alias:"sensor."+base+"_ac_remote_humidity",legacy_source:h.humidity_entity,claim:"conflict",live_state:hum}};
    temp.heads[0].delivery=delivery[k].temperature;humidity.heads[0].delivery=delivery[k].humidity;
    devices.push({id:k,name:h.name+" sensor",model:"Example Zigbee sensor",firmware:"1.2.3",battery:92-i*8,rssi:-68-i*8,lqi:175-i*20,measurements:[temp,humidity]});
    status[k]={room_f:t,setpoint_f:i?69:67.5,desired_f:i?69:72,next_f:i?null:69.5,next_at:now+18*60,ramping:!i,ramp_status:"waiting_interval",ramp_strategy:"time",runtime_status:i?"at_setpoint":"waiting_interval",hvac_action:i?"idle":"heating",mode:"heat",sensor_source:"physical",reason:i?"Manual override":"Guests Staying",special_id:i?null:"guests_staying",measurements:measurements[k],command:{phase:"confirmed",expected_f:i?69:67.5,reported_f:i?69:67.5,attempt:1}};
  }
  entity("sensor.example_pump_power","Heat pump electric power","sensor","","power","W");entity("sensor.example_pump_energy","Heat pump energy","sensor","","energy","kWh");entity("sensor.example_outdoor","Outside temperature","sensor","","temperature","°F");
  entity("input_select.example_home_state","Example Home State","input_select");entity("weather.example_home","Example weather","weather");
  const activity={active:{energy_kwh:1.25,intervals:8,seconds:2400,avg_power_w:1875},idle:{energy_kwh:0.1,intervals:4,seconds:1200,avg_power_w:300},off:{energy_kwh:0.02,intervals:2,seconds:600,avg_power_w:120},idle_off:{energy_kwh:0.04,intervals:2,seconds:600,avg_power_w:240},other:{energy_kwh:0.03},mixed:{energy_kwh:0.12},unknown:{energy_kwh:0.02}};
  const nowBucket=Math.floor(now/300)*300,points=Array.from({length:15},(_,i)=>{const active=i<4||i>9,room=65.4+i*.08,setpoint=i<5?67.5:i<10?69.5:72,b=i<8?0:1,df=Math.max(0,setpoint-room);return {ts:nowBucket-(14-i)*300,power_w:active?1550+i*55:160,interval_w:active?1600+i*40:150,active_count:active?1+b:0,outdoor_f:40+i*.12,combined_deficit_f:df+1,active_deficit_f:active?df:0,demand_index:Math.min(100,df/4*100),stable:i!==4&&i!==9,heads:{living:{room_f:room,head_current_f:room+.4,setpoint_f:setpoint,policy_f:72,mode:"heat",action:active?"heating":"idle",activity:active?"active":"idle",deficit_f:df},guest:{room_f:67.2,head_current_f:67.5,setpoint_f:69,policy_f:69,mode:"heat",action:b&&active?"heating":"idle",activity:b&&active?"active":"idle",deficit_f:1.8}}};});
  const events=[{ts:points[0].ts+12,head:"living",name:"Example living room",event_type:"confirmed",trigger:"initial_recovery",before_f:65.5,expected_f:67.5,reported_f:67.5},{ts:points[5].ts+15,head:"living",name:"Example living room",event_type:"confirmed",trigger:"interval_elapsed",before_f:67.5,expected_f:69.5,reported_f:69.5},{ts:points[10].ts+32,head:"living",name:"Example living room",event_type:"confirmed",trigger:"intermediate_reached",before_f:69.5,expected_f:72,reported_f:71.5}];
  const energy={energy_kwh:1.58,known_intervals:20,expected_intervals:22,points,per_pump:{example_pump:{energy_kwh:1.58,known_intervals:20,expected_intervals:22,idle_percent:6.33,activity,idle_points:[{outdoor_f:39.2,power_w:320,activity:"idle"},{outdoor_f:40,power_w:220,activity:"idle_off"},{outdoor_f:41,power_w:100,activity:"off"}]}}};
  const data={version:"0.5.1",config:c,inventory,home_state:"active",pumps:[{...c.pumps[0],heads:["living","guest"],power_w:1820,observed_mode:"heat",conflict:false,indoor_avg_f:66.8,indoor_median_f:66.8,indoor_valid_count:2,indoor_head_count:2,outdoor_f:41,outdoor_source:"sensor.example_outdoor",outdoor_source_kind:"built_in",outdoor_age_minutes:3.1}],status,esphome_links:links,sensor_delivery:delivery,resolved_mappings:resolved,legacy_migration:{heads:legacy,unmatched:[]},policy_entities:{living:"sensor.climate_manager_example_living_policy",guest:"sensor.climate_manager_example_guest_policy"},runtime:{specials:{guests_staying:{start:now-600,end:now+9000},arrival:{start:now+7200,end:now+14400},away:{start:now-300,end:now+7200}},special_history:{guests_staying:{status:"scheduled",activated_at:now-600}},overrides:{guest:{expires:now+3600,origin:"explicit"}},homecoming:now+7200},storage:{bytes:5242880},history:[{revision:11,saved_at:now-86400}]};
  return {data,energy,detail:{pump:"example_pump",period:"today",value:{points,events,reference_f:4,heads:{living:"Example living room",guest:"Example guest room"},by_active_count:[{count:0,intervals:4,avg_w:150,energy_kwh:0.05},{count:1,intervals:4,avg_w:1700,energy_kwh:0.57},{count:2,intervals:4,avg_w:1900,energy_kwh:0.63}]}},sensorData:{devices,monitor_options:{freshness_minutes:120,refresh_seconds:30},warning_minutes:61,since:now-72000,telemetry_enabled:true},history:events,now};
}

const GUIDE_SETTING_DEFAULTS={"evaluation_seconds":30,"startup_grace_seconds":90,"command_spacing_seconds":6,"confirmation_tolerance_f":0.6,"confirmation_timeout_seconds":120,"command_retry_count":2,"command_retry_seconds":30,"command_cooldown_minutes":15,"command_cooldown_retries":1,"per_head_spacing_seconds":300,"manual_echo_minutes":10,"manual_detection":true,"manual_duration_minutes":120,"manual_next_schedule":false,"manual_cancel_on_away":true,"manual_reset_expiry":true,"ramp_enabled":true,"ramp_threshold_f":3,"ramp_step_f":2,"ramp_interval_minutes":30,"ramp_max_minutes":240,"ramp_allow_internal":true,"ramp_strategy":"time","ramp_reached_tolerance_f":0.5,"demand_reference_f":4,"compressor_running_w":200,"compressor_low_w":800,"compressor_high_w":2000,"ramp_on_schedule":true,"ramp_on_occupancy":true,"ramp_on_special":true,"ramp_on_home_state":true,"stale_minutes":120,"humidity_stale_minutes":120,"activity_stale_minutes":90,"report_gap_warning_minutes":61,"occupancy_grace_minutes":30,"meter_stale_minutes":30,"sensor_push_master":false,"sensor_push_interval_seconds":60,"sensor_push_freshness_minutes":75,"sensor_push_on_report":true,"telemetry_enabled":true,"occupancy_telemetry":true,"weather_telemetry":true,"cover_telemetry":true,"energy_telemetry":true,"erv_telemetry":true,"retention_5m_days":90,"retention_hourly_days":730,"retention_events_days":90,"storage_limit_mb":1024,"discovery_hours":24,"notification_enabled":false,"adaptive_recovery_enabled":false,"demand_management_enabled":false};
const GUIDE_SETTING_BOUNDS={"evaluation_seconds":[15,300],"startup_grace_seconds":[30,600],"command_spacing_seconds":[3,60],"confirmation_tolerance_f":[0.1,1.5],"confirmation_timeout_seconds":[30,600],"command_retry_count":[0,5],"command_retry_seconds":[10,600],"command_cooldown_minutes":[5,1440],"command_cooldown_retries":[0,3],"per_head_spacing_seconds":[30,1800],"manual_echo_minutes":[2,60],"ramp_reached_tolerance_f":[0.1,2],"demand_reference_f":[0.5,15],"compressor_running_w":[20,5000],"compressor_low_w":[20,20000],"compressor_high_w":[20,30000],"manual_duration_minutes":[0,10080],"ramp_threshold_f":[1,15],"ramp_step_f":[1,5],"ramp_interval_minutes":[5,180],"ramp_max_minutes":[30,1440],"stale_minutes":[5,1440],"humidity_stale_minutes":[5,1440],"activity_stale_minutes":[5,1440],"report_gap_warning_minutes":[5,1440],"occupancy_grace_minutes":[0,240],"meter_stale_minutes":[5,1440],"retention_5m_days":[1,730],"retention_hourly_days":[1,3650],"retention_events_days":[1,730],"storage_limit_mb":[64,10000],"discovery_hours":[1,168],"sensor_push_interval_seconds":[15,240],"sensor_push_freshness_minutes":[5,1440]};
// [selector, matching text, callout title, possible values / interpretation]
const GUIDE_TOPICS=[
{id:"navigation",title:"Navigation & saving changes",tab:"All tabs",route:"shell",marks:[
[".badge","Revision","Configuration revision","Revision N is the saved configuration version. Unsaved changes means the draft differs from the saved configuration."],
["button","Refresh","Refresh","Reloads saved configuration and current status. If the draft has changes, asks before discarding them."],
["button","Save changes","Save changes","Commits the draft. Disabled when there are no changes or an operation is running. Device runtime actions are separate."],
["nav","","Navigation","Overview for live policy and energy; Equipment for assignments; Sensors for diagnostics; Profiles & Schedule for daily policy; Special Schedules for temporary policy; Settings for defaults; Simulator for previews; Data & History for exports; Help for this guide."]
]},
{id:"energy-today",title:"Whole-home energy today",tab:"Overview",route:"overview",crop:["h2","Energy today"],marks:[
["strong","kWh","Energy today","Sum of valid measured energy counter deltas across configured meters for the local day. A partial total excludes missing intervals rather than estimating their energy."],
["small","meter intervals available","Coverage","Available / expected meter intervals. Partial total means missing data. — means no valid total; zero is a measured value."],
["svg","","Measured power","Five-minute sampled electrical power in kW across configured heat pumps. Gaps indicate missing measurements; not proof of zero usage."]
]},
{ id:"home",title:"Home overview & controller",tab:"Overview",route:"overview",crop:["h2","Home overview"],marks:[
[".metric small","Indoor average","Indoor average","Mean of available room readings across configured heads, in °F. — means no usable room temperatures. It is not a floor-area weighted average."],
[".metric small","Current HVAC power","Current HVAC power","Sum of configured pump circuit watts ÷ 1,000. — means at least one pump has no current power reading; never assume zero."],
[".metric small","Head units assigned","Assigned heads","Assigned / configured, regardless of whether management is enabled. Fix missing assignments in Equipment."],
[".metric small","Controller","Saved controller mode","Monitor Only: policy preview, no setpoint writes; separately opted-in delivery may continue. Managed: enabled heads in Heat/Cool can receive setpoint commands. Paused: stops automatic setpoint and sensor delivery writes; telemetry may continue."],
[".status-tag","Active","Current Home State","Active, Standby, Hibernate (custom labels possible), or Unknown when helper state is unmapped. Unknown prevents a normal policy target."],
[".tag","pump mode conflicts","Mode conflicts / recovery counts","Number of pumps with both Heat and Cool requested, and number of heads currently ramping. These are informational counts; conflicts are not automatically resolved."],
[".field-title","Controller operating mode","Change controller mode","Choose Monitor Only, Paused or Managed (experimental), then Save changes. The mode displayed in the KPI is the saved value."],
["button","Evaluate now","Evaluation and troubleshooting","Evaluate now recalculates policy without clearing holds. Retry failed commands resets failed retries. Resume all schedules clears manual overrides and recovery clocks and permits retry; Special Schedules remain active."],
["button","Active","Set Home State","Active is usual daily policy; Standby is reduced comfort; Hibernate is the long-away policy. Buttons request the configured state; no direct compressor switching."]
]},
{id:"pump",title:"Outdoor heat pump card",tab:"Overview",route:"overview",crop:[".pump-card",""],marks:[
[".pill","Heat","Mode badge","Heat / Cool: inferred from reported activity. Unknown: no unambiguous active heat/cool observation. Mode conflict: both Heat and Cool are selected on assigned heads, irrespective of actual operation. Inferred mode is not a direct compressor signal."],
[".metric small","Current power","Instantaneous power","W ÷ 1,000 = kW. — means no valid fresh power reading. SPAN measures electrical circuit draw, including non-compressor loads."],
[".metric small","Electrical load","Electrical load classification","Unknown if no watts; Standby / low draw below running threshold; Low from running to low boundary; Medium from low to high boundary; High at/above high boundary. Defaults 200, 800, 2,000 W, configurable globally or per pump. Not compressor speed."],
[".metric small","Energy today","Energy consumed today","Valid counter deltas summed in kWh. Available / expected intervals and partial indicate coverage. No energy meter configured, History unavailable, No valid intervals yet, No elapsed intervals yet, or Loading… explain missing totals. A measured zero differs from —."],
[".metric small","Average indoor","Average & median indoor","Average = arithmetic mean of usable assigned head room readings. Median = middle sorted value (mean of middle two if even). Indoor readings = valid / assigned; — means no usable data."],
[".metric small","Outdoor","Outdoor reading","°F from saved override, discovered built-in sensor, or weather fallback. The source and age are shown below. — or No fresh outdoor reading means no fresh usable source."],
["h4","connected heads","Connected heads","Configured membership, not a count of active compressors. Each row shows reported HVAC action when available, otherwise selected mode; unknown is not idle."]
]},
{id:"room",title:"Room climate card",tab:"Overview",route:"overview",crop:[".room-card",""],marks:[
[".tag","Heating","HVAC action badge","Heating / Cooling / Idle / Off, Drying, Fan or other device-reported action. When absent the selected mode or Unknown is shown instead. Heating/Cooling means reported action, not power or heat output."],
["small","Source:","Device temperature source","Source is selected option (e.g. Internal, Room Temperature, API-based Room Temperature) or Unknown. API indicates delivery status; Internal Active/Inactive/Unknown reflects the internal flag, not the selected source alone."],
[".temp-reading","Room °F","Room temperature","Trustworthy mapped physical room measurement, or eligible internal fallback when enabled. — = no usable room reading; check source and freshness."],
[".metric small","Setpoint","Setpoint","Reported head target from Home Assistant, rounded/displayed in °F. — means unavailable. It may differ from final policy because of recovery, equipment rounding, or an unconfirmed command."],
[".metric small","Policy target","Policy target","Final resolved policy temperature before equipment rounding; — means no target (unmanaged, unsupported/off mode, or unknown Home State)."],
["small","Managed head","Policy reason","Managed head = configured enabled; Preview only = disabled. Reason may be schedule period, Special Schedule name, Occupancy comfort, Manual override, Standby/Hibernate, or unsupported/unmanaged/unknown state."],
["small","Waiting Interval","Controller runtime & sensor source","Runtime status covers command gating and recovery; see Recovery & command status. Physical = external measurement, internal = permitted fallback, unavailable/unknown = no trustworthy input."],
[".metric small","Temperature report","Temperature report & humidity","Fresh means usable; overdue is an advisory report gap, independent of invalidation. Stale, Unavailable, Awaiting Report, Invalid, Ambiguous, Unmapped mean not usable. Humidity % is independent; — means no valid reading."],
[".metric small","Temperature device activity","Device activity and diagnosis","Minutes since device activity, separate from temperature/humidity report. Recent messages do not renew a measurement. Diagnosis distinguishes fresh data, HA-only timestamps, missing measurement despite active or quiet device, overdue, or check measurements."]
]},
{id:"recovery",title:"Recovery & command status",tab:"Overview",route:"overview",crop:[".room-card",""],variant:"recovery",marks:[
["small","Command Retry Wait","Runtime state","Waiting / Monitor Only / Managed / Paused: evaluation or controller mode. Missing Setpoint: no reported target. Immediate / Step / Recovery Timeout Final: planned direct or incremental change. At Setpoint: no remaining write needed. Equipment Limits Unknown: missing equipment bounds/step. Equipment Standby Or Transition: suppressed during standby, defrost or preheat. Command Spacing: waiting for write safety interval. Command Sent / Awaiting Confirmation: awaiting reported setpoint."],
["strong","Recovery ·","Recovery setpoints","Current reported setpoint → next equipment-rounded step → final desired °F. — for next means not yet available; demand decreases apply directly subject to safeguards. The next step can be delayed."],
["p","Waiting:","Recovery timing & blockers","Next step eligible in N min / Interval deadline in N min / Interval eligible in N min: earliest interval eligibility (Time / Either / Both). Due at next eligible evaluation: deadline elapsed. Waiting for intermediate temperature, Paused: fresh room temperature required, Timing not available, or Waiting: [runtime status] explain blockers. Waiting Interval / Waiting Room Temperature / Waiting For Fresh Temperature are recovery states."],
["p","Command:","Command lifecycle & retry","Pending: command in flight. Confirmed: reported value matched tolerance. Retry Wait: timeout/error, retry scheduled. Cooldown: batch exhausted, wait for additional batch. Held / Command Failure Hold: retry budget exhausted, may clear on late acknowledgement, policy change or explicit retry. Cancelled: superseded/mode changed; Reconciled: failure reset. Requested is equipment-rounded; reported is HA readback, not proof of physical action. Attempt is per-batch number; earliest retry also respects spacing."],
["small","Dashboard policy sensor:","Policy sensor entity","Read-only HA entity ID exposing policy status, setpoint, next step, expiry, command phase, and recovery attributes for dashboard cards."]
]},
{id:"override",title:"Manual override controls",tab:"Overview",route:"overview",crop:[".room-card","Example guest room"],marks:[
["p","Override until","Override expiry & origin","Date/time or Indefinite. Explicit = entered using controller action; External Setpoint Detected = changed setpoint detected away from the command echo guard; legacy / unknown source = older record. Override applies in Active only; may expire at next schedule or duration."],
["summary","Controls & override","Expand controls","Enter override °F (45–95), then Override °F. Explicit override is preferable to inferring user intent during pending commands. It does not change Heat/Cool mode."],
["button","Resume schedule","Resume vs retry","Resume schedule clears this head’s override and recovery state and allows retry after reconciliation. Retry command only resets failed-command budget; does not remove the override."]
]},
{id:"energy",title:"Energy today & activity breakdown",tab:"Overview",route:"overview",crop:["h2","Energy by reported head activity"],variant:"summary",marks:[
[".field-title","Period","Period","Today, Yesterday or Last 7 calendar days. Uses Home Assistant local time. Refresh analysis fetches the selected period; energy is based on available validated intervals."],
["th","Total kWh","Total energy & coverage","Total measured counter deltas. Available / expected intervals, partial coverage or —. Missing is not zero. Overview Energy today graph separately plots total power samples and gaps."],
["th","Active kWh","Activity categories","Active: one or more heating/cooling heads. All idle: every head idle. All off: every head off. Idle + off: mix without active heads. Other: fan/dry/defrost/preheat. Changed: observed transition within interval. Unknown: insufficient state or changed membership. No physical compressor-runtime inference."],
["th","Idle share","Idle share","All-idle kWh ÷ total measured kWh × 100, not all idle time. — when denominator/coverage is insufficient."],
[".field-title","Inspect heat pump","Inspect heat pump","Choose a configured pump. Mean all-idle / all-off / idle+off power = category kWh ÷ measured elapsed hours × 1,000. Observed all-idle time sums classified interval seconds."],
["h3","Idle / off power versus outdoor temperature","Idle/off scatter","One point per valid measured interval, colored by category. X outdoor °F, Y interval mean W, not instantaneous. No points if outdoor temperature or meter data is missing."],
["button","Load / refresh detailed graphs","Detailed history","Fetch individual head and power history on demand. See the three inspection chapters for interpretation."]
]},
{id:"demand",title:"Inspection: power & demand graphs",tab:"Overview → Inspect heat pump",route:"detail",range:["Head activity & demand","Individual head history"],variant:"charts",marks:[
["h3","Head activity & demand","Detailed inspection","Five-minute snapshots within selected period and chosen pump. No snapshots = no recorded data yet; reload after telemetry collection."],
["h4","Electrical power","Electrical power","Instantaneous W = measured sample; interval-average W = delta kWh × 3,600,000 ÷ elapsed seconds. Missing samples break lines. Do not treat head count as measured compressor output."],
["h4","Active head count","Active head count","Number of assigned heads reporting heating/cooling. Zero means no reported active heads when state known; gaps mean unknown, not off."],
["h4","Outdoor temperature","Outdoor temperature","°F from the recorded source. Aligned on the same timeline as power for comparison, not proof of causation."],
["h4","Combined temperature deficit","Combined deficit","Heating max(0, setpoint−room), cooling max(0, room−setpoint), off = 0; sum in °F. Active-only series includes reported heating/cooling heads. Unknown head data makes the corresponding aggregate unavailable."],
["h4","Capacity-weighted demand index","Optional capacity-weighted demand index","100 × capacity-weighted average of min(1, deficit°F ÷ reference°F). 0–100%, only when all heat/cool head capacities are available. Uses configured nominal BTU/h, not Mitsubishi demand or measured heat output."],
["th","Measured intervals","Active-count summary","Grouped by known stable active head count, excluding changed activity/unknown membership. Mean watts = grouped energy ÷ grouped elapsed hours × 1,000; energy in kWh."],
["h4","Average power vs combined temperature deficit","Demand vs power scatter","X combined deficit, Y interval watts; color = active head count. Only stable valid intervals. Shows associations, not causation or per-head energy."]
]},
{id:"head-history",title:"Inspection: individual head history",tab:"Overview → Inspect heat pump",route:"detail",range:["Individual head history","Recovery & command timeline"],marks:[
[".field-title","Head","Choose head","Historical names of heads associated with this pump in the selected data range. Select a head to inspect its temperatures and command history."],
["h4","Example living room · temperatures","Temperature history","Room and reported head temperature may differ due to physical sensor/control source. Reported setpoint is staircase of observed commands; Policy target is the desired policy. Gaps = missing values. Each is in °F."],
["h4","Reported activity timeline","Activity timeline / heatmap","Orange = heating, blue = cooling, gray = idle, dark = off, purple = other, light gray = unknown. Individual rows = head identities. Hover for timestamp, action and setpoint. Long periods may be downsampled; use CSV for full detail."],
]},
{id:"command-history",title:"Inspection: recovery timeline",tab:"Overview → Inspect heat pump",route:"detail",range:["Recovery & command timeline",null],marks:[
["h3","Recovery & command timeline","Exact command event chronology","Shows recorded event timestamps, separate from five-minute samples. Earlier data without recorded triggers cannot be reconstructed. No command events recorded may mean telemetry has not flushed or no commands occurred."],
["h4","Confirmed setpoint changes","Confirmed temperature steps","Requested and reported values may differ by confirmation tolerance. Hover on markers for exact time and reason; only confirmed events are plotted here."],
["th","Event","Event types","Command Sent, Confirmed, Confirmation Timeout, Service Call Failed, Superseded, Cancelled or external setpoint detection, where recorded. A send is not an acknowledgement."],
["th","Trigger","Why a step occurred","Initial Recovery, Interval Elapsed, Intermediate Reached, Interval And Temperature. Other triggers include Small Change, Within Final Threshold, Recovery Timeout, Demand Reduction Or At Target, Manual Override, Recovery Disabled, Trigger Disabled, Sensor Unavailable or Unknown. Trigger reflects planning, not proof room was heated."],
["th","Requested → reported","Command comparison","Equipment-rounded target → HA reported setpoint in °F. — indicates a value was absent."],
["button","Export inspection CSV","CSV exports","Inspection exports per-head snapshots, demand and pump values; command timeline exports exact event times/reasons/attempts. Local downloads may expose household activity."],
]},
{id:"homecoming",title:"Homecoming scheduling",tab:"Overview",route:"overview",crop:["h2","Homecoming"],marks:[
["p","Scheduled:","Scheduled recovery start","Date/time or None; Last missed can appear when the planned transition could not execute in Managed mode. This is recovery start, not arrival."],
[".field-title","Arrival (local time)","Arrival","Choose local date/time in the future. Recovery starts arrival minus lead time."],
[".field-title","Recovery lead time","Lead time","0–1,440 minutes. Set Active this many minutes before arrival; gradual recovery can still take longer."],
[".field-title","Comfort Special Schedule","Optional comfort policy","None = regular Active policy; or an Active-eligible Special Schedule used from recovery start until arrival + comfort duration."],
[".field-title","Comfort after arrival","Comfort duration","Minutes following planned arrival. At expiry the normal schedule resumes unless another eligible rule/override wins."],
["button","Schedule","Schedule / cancel","Schedule stores the future transition; Cancel removes the planned Homecoming. Does not change mode or turn off heads on arrival."]
]},
{id:"sensors",title:"Sensor health & reporting",tab:"Sensors",route:"sensors",crop:["h2","Sensor health"],marks:[
[".metric small","Physical devices","Device / channel counts","Each physical sensor can have temperature, humidity or multiple channels. Fresh channels = fresh / total; Overdue / unavailable includes overdue or not-fresh channels."],
["p","Monitor timeout:","Monitor timeout and warning","Monitor freshness cap, local refresh seconds, and report-gap advisory warning. Effective per-channel limit = tightest applicable temperature/humidity and monitor limit."],
[".check","Needs attention only","Filter / refresh","Search devices or head units by name or entity ID; Needs attention only shows overdue/non-fresh channels. Refresh sensors reads diagnostics, does not probe the radio."],
[".sensor-device .pill","Example Zigbee sensor","Device metadata","Model, firmware, battery %, RSSI dBm and LQI as exposed by integration; — or Unknown indicates unavailable. Reporting configuration not probed. Signal metrics are diagnostic, not guaranteed range."],
[".sensor-channel .pill","Fresh","Measurement status and basis","Fresh; Overdue · Fresh (still usable until freshness limit); Stale; Unavailable; Awaiting Report; Invalid; Ambiguous; Unmapped. Actual Zigbee report validates the payload/timestamp. HA state timestamp is a fallback for policy, not verified radio delivery."],
[".metric small","Report age","Report age / effective limit / activity","Report age is elapsed from actual measurement (or HA timestamp fallback); effective freshness limit is the tightest cap. Zigbee activity is time of other/recent packets, separate from measurement. — = unknown."],
[".metric small","Last interval","Interval / freshness statistics","Last interval = elapsed between received reports. Fresh evaluations = usable evaluation samples / total sampled × 100; not continuous uptime. Statistics cover up to 24 hours since restart without backfill."],
["summary","Reporting statistics & mappings","Expanded statistics","Average, median, max, P95 and P99 of completed report intervals; late intervals exceed warning; reports observed/invalid, monitor session reports, freshness samples, actual source and monitor entity. Unassigned devices appear too."]
]},
{id:"equipment-pump",title:"Configure outdoor equipment",tab:"Equipment",route:"equipment",crop:["h2","Outdoor heat pumps"],marks:[
["button","+ Add heat pump","Add pump","Creates a draft compressor record. Name/model are descriptive. Set Supported floors (comma separated); one compressor may support several floors."],
[".field-title","SPAN power sensor","Power sensor","Choose a W/kW entity representing circuit instantaneous power. Not configured means no current draw/energy graph from that source. Do not choose a switch."],
[".field-title","SPAN energy sensor","Energy sensor","Choose cumulative Wh/kWh consumption counter. Counter resets or missing samples are excluded; do not use instantaneous W."],
[".field-title","Outdoor temperature override","Outdoor source","Blank = discover assigned head sensors then use weather fallback. Explicit temperature sensor overrides the automatic choice. Last saved source appears below."],
[".field-title","Running threshold","Pump thresholds","Blank = global. Numeric watts override informational running/low/high thresholds on this pump. Keep ascending values. Floors and model do not determine demand."],
["button","Delete heat pump","Remove pump","Only after reassigning connected heads. Removes configuration record, not physical equipment. Save changes commits draft."]
]},
{id:"assign",title:"Head assignments",tab:"Equipment",route:"equipment",crop:["h2","Head assignments"],marks:[
["select","All heads","Filter","All heads / Unassigned only / Assigned only. Search matches name, floor, profile and pump."],
["select","Choose heat pump","Bulk assignment","Select rows then choose a pump or Unassign. Assign selected updates draft; save to persist."],
["th","Floor","Floor & profile columns","Floor discovered from HA or explicit override. — = missing assignment. Profile is reusable policy linked to this head."],
["th","Outdoor heat pump","Individual association","Choose the physical pump for each head; Unassigned means no membership. This is essential for per-pump analytics and mode conflict detection."]
]},
{id:"head-setup",title:"Configure indoor head",tab:"Equipment → Indoor head units",route:"headFields",crop:[".grid",""],marks:[
[".field-title","Climate entity","Identity","Name is configurable; climate entity is read-only after addition to avoid reusing incorrect mappings. Remove/re-add to change."],
[".field-title","Profile","Climate profile / heat pump","Assign a profile and outdoor pump; Unassigned pump excludes per-pump grouping. These choices determine policy and analytics membership."],
[".field-title","Floor","Floor & room","Use HA floor/area by default; custom floor or room override selects alternate location. Room assignment scopes occupancy and coverings."],
[".field-title","Enable climate management","Managed head","Checked permits setpoint control only when global mode is Managed; unchecked previews policy. Sensor delivery has independent enable."],
[".field-title","Physical room temperature","Physical sensor mappings","Select physical temperature/humidity sensors or Automatic to resolve legacy mapping. Saved source shows actual resolved entity; no mapping means unresolved."],
[".field-title","Rated heating BTU/h","Rated capacities","Optional heating/cooling nameplate BTU/h. Blank permits unweighted deficit but disables capacity-weighted index where required. Not actual output."],
[".field-title","Internal sensor active","Equipment flags","Internal ON allows configured internal fallback if sufficiently fresh. Standby, Defrost and Preheat ON suppress automated setpoint writes. Unmapped flags mean no observation of that protection."]
]},
{id:"delivery",title:"ESPHome delivery & temperature source",tab:"Equipment → Indoor head units",route:"headFields",crop:["h2","ESPHome sensor delivery"],marks:[
["p","ESPHome node:","ESPHome identity","Verified node and API capable, Report actions not registered, shared-node ambiguity, or unverified. Only matching node actions are allowed."],
[".field-title","Temperature source on device","Source selector","Device-specific options such as Internal, Room Temperature or API-based Room Temperature. Selection changes device immediately after confirmation, not via Save. Unavailable/ambiguous selector requires device page."],
["p","Internal sensor:","Internal sensor flag","Active / Inactive / Unknown. Active indicates head is using internal sensor (may have fallen back). Selection and actual use can differ."],
[".field-title","Enable sensor delivery for this head","Enable delivery","Requires both this per-head checkbox and master enable; Paused stops pushes. API-based source without delivery may fall back; delivery with non-API source may not control temperature."],
[".field-title","Temperature report action","Temperature & humidity report action","Auto-discover, exact matching service (may be unavailable), Do not send this measurement, or Invalid previous selection. Only source belonging to the verified head can send."],
["p","Physical source:","Source and report age","Mapped physical measurement and age. Effective delivery limit is minimum of head/global push limit and monitor measurement limit. °C payload for temperature, % for humidity."],
["p","Temperature:","Delivery result","Delivering = successful previous service call with current usable source (not proof head uses value). Sending / Waiting To Send: request pending/due. Disabled / Paused: gated. Awaiting Report / Stale / Measurement Unavailable / Unverified Source: no verified fresh reading. Action Not Configured / Action Unavailable / Action Wrong Device / node ownership ambiguity: check node action. Error: failed call. Last successful call Never or timestamp and value."]
]},
{id:"legacy",title:"Legacy mapping migration",tab:"Equipment",route:"equipment",crop:["h2","Legacy mapping migration"],marks:[
["summary","Review mappings and alias ownership","Migration preview","Shows current aliases, physical source and ownership. Unmatched alias means add corresponding head before retiring old integration. Mapping disagreement needs review."],
["th","Existing alias","Existing alias vs physical source","Remote alias is the legacy HA output; physical source is actual sensor. They are not interchangeable. Differs from existing alias indicates mismatch."],
["th","Alias ownership","Ownership statuses","Ready = exact ID free. Conflict = another owner/state exists. Registered = our registry entity but no state yet. Owned = our entity with state. Wrong Entity Id = owned registration has different ID; resolve safely. No automatic takeover."],
["button","Import missing physical mappings","Import / stage","Import missing mappings fills draft only. Stage legacy aliases opts in mapped heads; save, release old owner only after verifying migration, then verify mappings. Never delete old integration prematurely."]
]},
{id:"occupancy",title:"Presence, coverings & room observations",tab:"Equipment → Indoor head units",route:"headFields",crop:["h2","Room sensors & coverings"],marks:[
["h4","Approved presence sources","Presence sources","Choose approved occupancy/presence/motion sensors scoped to room; remove via ×. None selected = occupancy unknown, not vacant."],
[".field-title","Allow selected sensors to influence policy","Occupancy permission","Checked permits selected sources to inform policy where profile occupancy comfort is enabled. Discovery alone does not change policy. Vacancy delay preserves recent occupied state."],
["small","Automatically observed room coverings:","Window covering discovery","Lists eligible covers in assigned HA area; None if not found. Observation only, no shade commands."],
["h4","Additional window coverings","Manual coverings / opening sensors","Add other room-scoped cover and opening entities. Used as telemetry context; no automatic window/shade control."]
]},
{id:"profiles",title:"Daily schedule & climate profiles",tab:"Profiles & Schedule",route:"profiles",crop:["h2","Climate profiles"],marks:[
["button","New profile","Profile management","Create reusable heat/cool temperature schedule. Duplicate copies profile; Delete requires no assigned heads or Special Schedules."],
[".field-title","Name","Profile name","User-defined label. Assign heads under Equipment; references stay stable by internal ID."],
["th","Heat °F","Heating/cooling targets","Each scheduled period has Heat and Cool °F values (45–95). Standby and Hibernate rows replace Active period targets when away unless eligible special policy applies. Only the selected HVAC mode is used."],
[".field-title","Occupancy comfort","Occupancy comfort","Enable for approved presence to apply alternate Active comfort in eligible periods; otherwise normal schedule."],
["h4","Eligible occupied periods","Eligible periods","Choose daily blocks, e.g. Daytime; outside selected periods, occupied comfort does not apply."],
[".field-title","Occupied heating °F","Occupied setpoints","Separate heat/cool values. Occupancy comfort loses to eligible Special Schedule or manual override."],
["summary","Inherited settings / overrides","Inheritance","Global → profile → individual head; eligible settings may be overridden at profile/head level. Inherited uses upstream value; Reset removes local override."]
]},
{id:"daily",title:"Daily schedule periods",tab:"Profiles & Schedule",route:"profiles",crop:["h2","Daily schedule"],marks:[
[".schedule-segment","00:00","Timeline","Wraps midnight; each block starts at configured local time and lasts until next start. Width reflects duration. Example defaults 06:00 Wakeup, 09:00 Daytime, 17:00 Evening, 20:00 Sleep."],
[".field-title","Period","Name and start","Name is editable, HH:MM local time. Most recent start wins including previous day before first period. Applies to a shared daily schedule."],
["button","Delete","Delete period","Removes period from all profile and Special Schedule tables and occupancy eligibility. At least one period must remain."],
["button","Add schedule period","Add period","Creates a new period with initial targets in existing profiles/specials. Review values and save."]
]},
{id:"special",title:"Special Schedule groups & activation",tab:"Special Schedules",route:"specials",crop:["h2","Special Schedules"],marks:[
["h3","Active","Status groups","Active: time window open and Home State eligible; may lose to another rule. Suspended: activated but incompatible Home State. Upcoming: start in future. Inactive: no activation or expired. Count = schedules, not heads."],
["p","eligible managed heads currently","Actual winning heads","Heads using this special / eligible enabled heads. Other manual or higher-priority schedules may win; not necessarily heating."],
["h4","Affected climate profiles","Affected profiles / Home States","Select target profiles, not individual devices. Eligible Home States selects Active, Standby and/or Hibernate. No activation outside configured states."],
[".field-title","Priority","Priority and defaults","Higher priority wins; equal priority stable ID order. Default duration minutes; 0 = indefinite. Temperature table defines heat/cool setpoint per period."],
[".field-title","Start (blank = now)","Activation start","Blank = now; date/time = future start. Activation is not the same as editing or saving policy definition."],
[".field-title","Expiry method","Expiry choices","Duration (minutes, 0 indefinite), Specific expiry (timestamp after start), Indefinite (until deactivation). Preview displays actual start/end or Choose expiry."],
["button","Replace activation","Activation actions","Activate / schedule or Replace activation. Deactivate cancels this activation, Extend by duration above extends finite active expiry; Deactivate all cancels all. Duplicate/Delete edit definitions; save configuration separately."]
]},
{id:"general",title:"General settings & Home State helper",tab:"Settings",route:"settings",crop:["h2","General"],marks:[
[".field-title","Home State helper","Home State helper","Choose input_select or leave blank for integration-local Home State. The helper options must match configured strings."],
[".field-title","Appearance","Appearance","Follow Home Assistant, Light or Dark. Preview immediately; save to persist."],
[".field-title","Active option","State labels","Define distinct values for Active, Standby, Hibernate. Unmapped/unknown helper state cannot resolve a normal policy."],
[".field-title","Sidebar title","Sidebar appearance","Display title and mdi: icon name. Both take effect after Home Assistant restart."]
]},
{id:"environment",title:"Weather, solar & ERV telemetry",tab:"Settings",route:"settings",crop:["h2","Environment & ventilation"],marks:[
[".field-title","Weather entity","Weather","Choose HA weather entity. Used for observations and outdoor temperature fallback; no weather control."],
["h4","Environment & solar sensors","Environment / solar entities","Add relevant sensors, e.g. humidity, wind, solar production. None selected = not configured. Data is read-only."],
["h4","ERV telemetry entities","Ventilation observations","Add ERV sensor, binary sensor, fan, select or switch state for history; never controls ventilation or switches."]
]},
{id:"recovery-settings",title:"Gradual recovery settings",tab:"Settings → Controller settings",route:"settings",crop:["summary","Gradual recovery ·"],marks:[
[".field-title","Gradual recovery","Enable or disable","Enabled allows gradual demand-increasing changes per source. Disabled applies final target directly, subject to safeguards."],
[".field-title","Ramp threshold (°F)","Threshold / step","Threshold default 3°F: larger increases eligible. Ramp step default 2°F: nominal increment anchored to current setpoint or room reading, equipment-rounded."],
[".field-title","Recovery interval (minutes)","Recovery interval","Default 30 min from previous acknowledgement; may be overridden by profile/head. Other triggers or protections may change timing."],
[".field-title","Advance recovery when","Advancement strategy","Interval elapsed; Intermediate temperature reached; Either trigger; Both triggers. For intermediate reached, heat if room ≥ setpoint−tolerance or cool if room ≤ setpoint+tolerance."],
[".field-title","Maximum recovery (minutes)","Maximum recovery","Default 240 min. With trustworthy room temperature, eventual direct final target; large recovery pauses for missing measurements."],
[".field-title","Ramp schedule changes","Source-specific enables","Switch recovery on/off for schedule, occupancy, Special Schedules and Home State changes. Demand reductions can apply immediately."]
]},
{id:"retry-settings",title:"Command confirmation & retry settings",tab:"Settings → Controller settings",route:"settings",crop:["summary","Command confirmation & retries ·"],marks:[
[".field-title","Setpoint confirmation tolerance","Tolerance","Default 0.6°F. Absolute permitted error between changed reported setpoint and equipment-rounded command. Unchanged old value cannot confirm. Independent of write deadband."],
[".field-title","Confirmation timeout","Timeout","Default 120 seconds before a pending attempt is considered unconfirmed."],
[".field-title","Retries per batch","Retries and delay","Default 2 additional attempts, 30 seconds earliest delay. 0 retries disables within-batch retries; per-head/group spacing may lengthen this."],
[".field-title","Failure cooldown","Cooldown / additional batches","Default 15 minutes after exhaustion, 1 additional batch. When exhausted the head holds until explicit retry, valid late acknowledgement or changed policy target."],
[".field-title","Per-head command spacing","Per-head spacing","Default 300 seconds between requests to one head including retries. Group spacing (Safeguards) limits requests between all heads."],
]},
{id:"other-settings",title:"Settings reference & safeguards",tab:"Settings",route:"settings",crop:["h2","Controller settings"],variant:"settings-index",marks:[
["input","Search settings","Search settings","Type setting name or term; matching categories expand with inline help. Clear to restore all groups."],
["summary","Manual overrides ·","Manual overrides","Detect external changes, duration (0 indefinite), next schedule boundary, cancel on away, reset expiry, guard after controller writes. These do not override explicit device protection."],
["summary","Occupancy ·","Occupancy","Vacancy delay: retain occupied state following approved sensors OFF; unknown source states remain unknown."],
["summary","Safeguards ·","Safeguards","Measurement/device activity limits, report gap warning, allowed internal fallback, meter freshness, startup grace and group spacing. Tighter monitor freshness wins. Too-old data = missing, not unchanged."],
["summary","Power & demand analytics ·","Power & demand","Running/low/high watt boundaries and demand reference °F. Informational classification only; no power control."],
["summary","ESPHome sensor delivery ·","Delivery","Master enable, push interval, freshness cap, push on real report. Separate from climate setpoints; per-head opt-in still required."],
["summary","Data collection ·","Telemetry","Enable snapshots/occupancy/weather/cover/energy/ERV observations. Collection remains enabled in Monitor Only and Paused if selected."],
["summary","Data retention & storage ·","Retention","Five-minute days, hourly days, decision/transition days, DB soft MB limit. Soft limit suspends telemetry growth, not climate control."],
["summary","Advanced ·","Advanced / reserved","Evaluation interval and registry discovery cadence. Future adaptive recovery, demand management and external notifications are disabled placeholders, not operational."]
]},
{id:"simulator",title:"Policy simulator",tab:"Simulator",route:"simulator",crop:["h2","Policy simulator"],marks:[
[".field-title","Home State","Home State / HVAC mode","Active, Standby, Hibernate; Heat, Cool, Off. Simulation only, uses unsaved draft."],
[".field-title","Entity Id","Head choice","All heads or specific climate entity. Does not write equipment."],
[".field-title","Occupied","Occupancy and date","Checked = occupied. Optional local date/time; blank = now. Tests applicable schedule and occupancy comfort."],
["h4","Simulated Special Schedules","Special Schedules","Check schedules to simulate eligibility/priority along with Home State. Provides predicted resolution."],
["button","Preview policy","Preview result","Final desired °F and reason, or No change. First recovery step and trigger when provided, before equipment rounding. Not a guarantee of actual runtime command or equipment response."]
]},
{id:"data",title:"Data, configuration & decision history",tab:"Data & History",route:"dataPage",marks:[
["p","Database:","Storage","Current sampled database MB (or Not yet sampled), error if unavailable. Soft-limit and retention settings control growth."],
["p","Export number of days:","Telemetry export","Number of days 1–365. Include occupancy fields optional. Generate ZIP requests local export of observed snapshots, summaries and events. Even without occupancy, exports can reveal household activity."],
["button","Download configuration","Configuration backup","Downloads current draft JSON; save first for committed backup. Does not export telemetry database."],
["button","Import configuration","Import configuration","Select schema-compatible JSON, preview Merge (keep matching records, add compatible missing) or Replace (replace draft). Apply to draft selects Monitor Only and requires Save. No immediate physical writes."],
["button","Restore in Monitor Only","Configuration history","Restore selected recorded revision in Monitor Only after confirmation. Telemetry retained; review saved configuration/enablement."],
["button","Load last 7 days","Decision history","Load observed decisions and command events from last seven days. Flushed each five-minute telemetry interval. Desired target, source/reason, runtime status or requested/reported value and trigger. Not every evaluation is logged."]
]}
];

// Build a detached read-only screen using the production renderer, not the
// user's data. Clone before mounting: event handlers and live controls are
// deliberately discarded. No connection, websocket, timers or service calls.
function guideMatch(root,selector,label=""){
  const candidates=[...root.querySelectorAll(selector)];
  if(root.matches?.(selector))candidates.unshift(root);
  if(!label)return candidates[0];
  const norm=s=>String(s??"").trim().replace(/\s+/g," ").toLowerCase();
  const texts=e=>[e.textContent,e.getAttribute("aria-label"),e.getAttribute("placeholder"),e.value].map(norm);
  const q=norm(label);
  return candidates.find(e=>texts(e).some(t=>t===q))||candidates.find(e=>texts(e).some(t=>t.startsWith(q)))||candidates.find(e=>texts(e).some(t=>t.includes(q)));
}
function guideScreen(topic){
  const f=guideFixture(),demo=new ClimateManagerPanel(),root=node("div");
  demo.ws=()=>{throw Error("Illustrated Help is read-only");};
  demo.accept(f.data,true);demo.energy=f.energy;demo.sensorData=f.sensorData;demo.history=f.history;
  demo.analysisPump="example_pump";demo.detailHead="living";
  demo.hcDraft={arrival:new Date((f.now+14400)*1000-new Date((f.now+14400)*1000).getTimezoneOffset()*60000).toISOString().slice(0,16),lead:120,special:"arrival",comfort:120};
  demo.expanded=new Set(["overview:living","overview:guest","pump:example_pump","sensor:living:temperature:1:sensor.example_living_temperature","legacy-migration","profile:living_area","special:guests_staying","settings:weather","settings:erv"]);
  if(topic.crop?.[0]==="summary")demo.expanded.add("settings:"+topic.crop[1].split(" ·")[0]);
  if(topic.variant==="recovery"){
    Object.assign(f.data.status.living,{runtime_status:"command_retry_wait",command:{phase:"retry_wait",expected_f:69.5,reported_f:67.5,attempt:2,retry_at:f.now+120}});
  }
  demo.sim={home_state:"active",hvac_mode:"heat",occupied:true,entity_id:"climate.example_living",special_ids:["guests_staying"],datetime:""};
  demo.simResult={decisions:[{name:"Example living room",desired_f:72,reason:"Guests Staying",recovery_preview:{next_f:68,trigger:"initial_recovery"}}]};
  if(topic.route==="headFields")demo.headFields(root,demo.draft.heads[0]);
  else if(topic.route==="detail"){demo.detail=f.detail;demo.pumpDetail(root);}
  else if(topic.route==="shell"){demo.render();root.append(demo.shadowRoot.querySelector("header"),demo.shadowRoot.querySelector("nav"));}
  else demo[topic.route](root);
  let originals=[...root.children];
  if(topic.crop){
    const hit=guideMatch(root,...topic.crop);
    if(!hit)throw Error("Missing example section: "+topic.id);
    originals=[topic.crop[0]==="h2"?hit.closest("section"):topic.crop[0]==="summary"?hit.closest("details"):hit];
  }
  if(topic.range){
    const start=originals.findIndex(e=>e.tagName==="H3"&&e.textContent===topic.range[0]);
    const stop=topic.range[1]?originals.findIndex(e=>e.tagName==="H3"&&e.textContent===topic.range[1]):originals.length;
    if(start<0||stop<=start)throw Error("Missing example range: "+topic.id);
    originals=originals.slice(start,stop);
  }
  const screen=node("div",null,"guide-screen"),body=node("div",null,"guide-frozen");
  body.inert=true;body.setAttribute("aria-label","Noninteractive example screen");
  for(const original of originals){
    const copy=original.cloneNode(true);
    // Current values are properties, not necessarily reflected as attributes.
    const inputs=[...original.querySelectorAll("input,select,textarea")],copies=[...copy.querySelectorAll("input,select,textarea")];
    for(let i=0;i<inputs.length;i++){if(inputs[i].type!=="file")copies[i].value=inputs[i].value;copies[i].checked=inputs[i].checked;}
    body.append(copy);
  }
  const matches=topic.marks.map(([selector,label])=>guideMatch(body,selector,label));
  const missing=[];
  matches.forEach((target,i)=>{
    if(!target){missing.push(i+1);return;}
    const mark=node("span",i+1,"guide-number");mark.setAttribute("aria-hidden","true");
    if(["INPUT","SELECT","TEXTAREA","SVG"].includes(target.tagName.toUpperCase()))target.before(mark);
    else target.append(mark);
  });
  screen.append(body);return {screen,missing};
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
      this.accept(saved,true);this.energy=null;this.energyError=false;this.analysisData=null;this.detail=null;this.analysisToken++;this.analysisLoading=false;const assigned=saved.config.heads.filter(h=>h.pump).length;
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

      .guide-toolbar{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;margin:12px 0 18px}.guide-toolbar>*{width:100%;min-width:0}.guide-screen{overflow-x:auto;border:1px solid var(--cm-line);border-radius:12px;background:var(--cm-bg);padding:12px;margin:10px 0 18px}.guide-frozen{pointer-events:none;user-select:none;min-width:0}.guide-frozen>.card:last-child{margin-bottom:0}.guide-frozen>details{padding:10px;background:var(--cm-card);border-radius:10px}.guide-frozen svg{max-width:100%}.guide-frozen .scroll{overflow:visible}.guide-caption{color:var(--cm-muted);font-size:12px;margin:5px 0}.guide-number{display:inline-flex;vertical-align:middle;align-items:center;justify-content:center;min-width:23px;height:23px;padding:0 5px;border-radius:50%;margin-inline:6px;flex:0 0 auto;background:var(--cm-accent);color:var(--cm-on);font-size:12px;line-height:1;font-weight:750;box-shadow:0 0 0 2px var(--cm-card);white-space:nowrap}.guide-note>.guide-number{margin:2px 0}.guide-notes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:0 18px}.guide-note{display:flex;gap:11px;align-items:flex-start;padding:12px 0;border-top:1px solid var(--cm-line);min-width:0}.guide-note>div{min-width:0}.guide-note h4{margin:0 0 4px}.guide-note p{margin:0;color:var(--cm-muted);overflow-wrap:anywhere}.guide-screen .guide-number{position:relative;z-index:1}.guide-screen .metric small .guide-number{font-size:12px}.guide-screen .schedule-strip .guide-number{margin-inline:2px}.guide-screen nav{margin:0}.guide-screen header{margin:0 0 8px}
      @media(max-width:700px){.guide-toolbar{grid-template-columns:1fr}.guide-screen{padding:7px}.guide-note{gap:9px}}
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
    const status=node("div",null,"row");status.append(node("span",c.home_options[d.home_state]||"Unknown","tag status-tag"),node("span",d.pumps.filter(p=>p.conflict).length+" pump mode conflicts","tag"),node("span",active.filter(h=>h.ramping).length+" ramping","tag"));top.append(status);for(const p of committed.specials||[]){const run=d.runtime.specials?.[p.id];if(run&&run.start<=Date.now()/1000&&(run.end==null||run.end>Date.now()/1000))top.append(node("span",(p.states.includes(d.home_state)?"● ":"Ⅱ ")+p.name+" · "+(p.states.includes(d.home_state)?"until "+when(run.end):"suspended"),"tag"));}
    this.field(top,"Controller operating mode",c.operating_mode,v=>c.operating_mode=v,{options:[{value:"monitor",label:"Monitor Only"},{value:"paused",label:"Paused"},{value:"managed",label:"Managed (experimental)"}],help:"Save changes to activate. Only individually enabled heads are eligible."});
    const actions=node("div",null,"row");for(const k of ["active","standby","hibernate"])actions.append(this.btn(c.home_options[k],()=>this.action("set_home_state",{home_state:k})));actions.append(this.btn("Evaluate now",()=>this.action("evaluate_now")),this.btn("Retry failed commands",()=>this.action("retry_failed_commands")),this.btn("Resume all schedules",()=>{if(window.confirm("Clear all manual overrides and retry failed commands? Special Schedules remain active."))this.action("resume_all_schedules");}));top.append(actions);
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
      const watts=p.power_w,threshold=k=>p[k]??committed.settings?.[k]??({compressor_running_w:200,compressor_low_w:800,compressor_high_w:2000})[k];this.value(m,"Electrical load",!Number.isFinite(watts)?"Unknown":watts<threshold("compressor_running_w")?"Standby / low draw":watts<threshold("compressor_low_w")?"Low":watts<threshold("compressor_high_w")?"Medium":"High").title="Measured circuit watts compared with configurable thresholds. Not a compressor frequency or operating-mode measurement.";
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
        const link=d.esphome_links?.[h.id],delivery=d.sensor_delivery?.[h.id]?.temperature;
        if(link)x.append(node("small","Source: "+(link.selector?.selected||"Unknown")+" · API: "+titleCase(delivery?.status||"unknown")+" · Internal: "+(link.internal==="on"?"Active":link.internal==="off"?"Inactive":"Unknown")));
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
        if(s.ramping){const block=node("div",null,"warning-box");block.append(node("strong","Recovery · "+fmtF(s.setpoint_f)+" → "+fmtF(s.next_f)+" → "+fmtF(s.desired_f)));
          const blocked=["awaiting_confirmation","command_sent","command_retry_wait","command_cooldown","command_failure_hold","equipment_standby_or_transition"].includes(s.runtime_status);
          const next=s.next_command_at||s.next_at;const remain=next?Math.max(0,Math.ceil((next-Date.now()/1000)/60)):null;
          block.append(node("p",blocked?"Waiting: "+titleCase(s.runtime_status):s.ramp_status==="waiting_for_fresh_temperature"?"Paused: fresh room temperature required":s.ramp_strategy==="temperature"&&s.ramp_status==="waiting_room_temperature"?"Waiting for intermediate temperature":remain===null?"Timing not available":remain===0?"Due at next eligible evaluation":(s.ramp_strategy==="either"?"Interval deadline in ":s.ramp_strategy==="both"?"Interval eligible in ":"Next step eligible in ")+remain+" min"));
          block.title="Next setpoint is rounded to equipment limits. Time is earliest eligibility, not a promise; acknowledgement, room temperature, spacing and protections can delay it.";x.append(block);}
        const policyEntity=d.policy_entities?.[h.id];if(policyEntity)x.append(node("small","Dashboard policy sensor: "+policyEntity));
        const cmd=s.command;if(cmd?.phase){const note=node("p","Command: "+titleCase(cmd.phase)+" · requested "+fmtF(cmd.expected_f)+" · reported "+fmtF(cmd.reported_f)+(cmd.attempt?" · attempt "+cmd.attempt:"")+(cmd.retry_at?" · earliest retry "+when(cmd.retry_at):""),["held","retry_wait","cooldown"].includes(cmd.phase)?"warning-box":"muted");note.title="Requested value is equipment-rounded. Confirmation uses the configured tolerance; failed requests do not become manual overrides.";x.append(note);}

        if(d.runtime.overrides[h.id])x.append(node("p","Override until "+when(d.runtime.overrides[h.id].expires)+" · "+titleCase(d.runtime.overrides[h.id].origin||"legacy / unknown source"),"warning-box"));
        this.lazy(x,"Controls & override","overview:"+h.id,b=>{const input=node("input");input.type="number";input.setAttribute("aria-label","Override temperature for "+h.name);input.min="45";input.max="95";input.value=s.setpoint_f??70;b.append(input,this.btn("Override °F",()=>this.action("set_manual_override",{entity_id:h.entity_id,temperature_f:Number(input.value)})),this.btn("Resume schedule",()=>this.action("clear_manual_override",{entity_id:h.entity_id})),this.btn("Retry command",()=>this.action("retry_failed_commands",{entity_id:h.entity_id})));});
        rows.append(x);
      }
    }
    if(!committed.heads.length)sec.append(node("p","No configured heads. Open Equipment to add units.","muted"));
    const hs=this.section(parent,"Homecoming","Schedule the future transition to Active (Managed mode only).");hs.append(node("p","Scheduled: "+(d.runtime.homecoming?when(d.runtime.homecoming):"None")+(d.runtime.homecoming_missed?" · Last missed: "+when(d.runtime.homecoming_missed):"")));
    this.hcDraft??={arrival:"",lead:120,special:"",comfort:120};const hc=this.hcDraft;
    const hcGrid=node("div",null,"grid");hs.append(hcGrid);
    this.field(hcGrid,"Arrival (local time)",hc.arrival,v=>hc.arrival=v,{type:"datetime-local",noDirty:true});
    this.field(hcGrid,"Recovery lead time (minutes)",hc.lead,v=>hc.lead=v,{type:"number",min:0,max:1440,noDirty:true,help:"Switch to Active this many minutes before arrival. Allows gradual recovery."});
    this.field(hcGrid,"Comfort Special Schedule",hc.special,v=>hc.special=v,{options:[{label:"None — normal Active policy",value:""},...(c.specials||[]).filter(q=>q.states.includes("active")).map(q=>({label:q.name,value:q.id}))],noDirty:true,help:"Optional schedule to activate at recovery start and expire after arrival."});
    this.field(hcGrid,"Comfort after arrival (minutes)",hc.comfort,v=>hc.comfort=v,{type:"number",min:0,noDirty:true});
    hs.append(this.btn("Schedule",()=>{const arrival=new Date(hc.arrival).getTime()/1000;if(Number.isFinite(arrival)&&hc.lead>=0&&hc.comfort>=0)this.action("schedule_homecoming",{start:arrival-hc.lead*60,...(hc.special?{special_id:hc.special,end:arrival+hc.comfort*60}:{})});}),this.btn("Cancel",()=>this.action("schedule_homecoming")));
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
    this.pumpDetail(b);
  }
  async loadPumpDetail(){
    if(!this.analysisPump||this.detailLoading)return;
    const period=this.analysisPeriod,data=period==="today"?this.energy:this.analysisData;
    if(!data?.start||!data?.end)return;
    const pump=this.analysisPump;this.detailLoading=true;this.detailError="";this.updateActivityAnalysis();
    try{const value=await this.ws("pump_detail",{pump,start:Date.parse(data.start)/1000,end:Date.parse(data.end)/1000});this.detail={pump,period,value};}
    catch(e){this.detailError=e.message||"Could not load historical data";}
    finally{this.detailLoading=false;this.updateActivityAnalysis();}
  }
  pumpDetail(parent){
    parent.append(node("h3","Head activity & demand"));
    parent.append(this.btn(this.detailLoading?"Loading…":"Load / refresh detailed graphs",()=>this.loadPumpDetail()));
    if(this.detailError)parent.append(node("p",this.detailError,"error"));
    if(this.detail?.pump!==this.analysisPump||this.detail?.period!==this.analysisPeriod)return;
    const data=this.detail.value,points=data.points||[];
    if(!points.some(p=>Number.isFinite(p.power_w)||Object.keys(p.heads).length)){parent.append(node("p","No recorded snapshots in this period.","muted"));return;}
    const ids=Object.keys(data.heads),colors=["#e87930","#2589db","#22a68c","#906cce","#d74c78","#9c8e26","#4f7b9b","#a56b4c","#418447","#8b85b3"];
    const color=i=>colors[i%colors.length];
    this.detailChart(parent,"Electrical power",points,[{name:"Meter interval average W",get:p=>p.interval_w,color:"#2589db"},{name:"Instantaneous W",get:p=>p.power_w,color:"#83b7d3"}],"W");
    this.detailChart(parent,"Active head count",points,[{name:"Heating / cooling heads",get:p=>p.active_count,color:"#22a68c"}],"heads",true);
    this.detailChart(parent,"Outdoor temperature",points,[{name:"Outdoor °F",get:p=>p.outdoor_f,color:"#906cce"}],"°F");
    this.detailChart(parent,"Combined temperature deficit",points,[{name:"All heat/cool heads",get:p=>p.combined_deficit_f,color:"#e87930"},{name:"Heating/cooling heads only",get:p=>p.active_deficit_f,color:"#22a68c"}],"°F",true);
    parent.append(node("p","All four charts share the same five-minute time axis. Active count is the number reporting heating/cooling (not just enabled). Deficit = max(0, setpoint − room) in heat, or max(0, room − setpoint) in cool, summed in °F; off contributes zero. Missing data is not zero. Watt average = counter kWh delta × 3,600,000 ÷ elapsed seconds.","muted"));
    if(points.some(p=>Number.isFinite(p.demand_index))){this.detailChart(parent,"Capacity-weighted demand index",points,[{name:"Relative demand %",get:p=>p.demand_index,color:"#d74c78"}],"%",true);parent.append(node("small","Weighted mean of min(1, deficit ÷ "+data.reference_f+"°F) × 100, weighted by configured nominal BTU/h. Requires all heat/cool heads to have a capacity. Not actual output or manufacturer demand."));}
    const rows=node("table");const hdr=node("tr");["Active heads","Measured intervals","Mean interval power","Energy"].forEach(v=>hdr.append(node("th",v)));rows.append(hdr);
    for(const r of data.by_active_count){const tr=node("tr");[r.count,r.intervals,Math.round(r.avg_w)+" W",r.energy_kwh.toFixed(2)+" kWh"].forEach(v=>tr.append(node("td",v)));rows.append(tr);}parent.append(rows);
    parent.append(node("small","Mean power = summed energy ÷ summed elapsed hours. Groups exclude changed activity or unknown membership; same endpoint state does not guarantee uninterrupted operation."));
    const scatter=points.filter(p=>p.stable&&Number.isFinite(p.interval_w)&&Number.isFinite(p.combined_deficit_f));
    this.demandScatter(parent,scatter);
    parent.append(node("h3","Individual head history"));
    this.detailHead=ids.includes(this.detailHead)?this.detailHead:ids[0];
    this.field(parent,"Head",this.detailHead,v=>{this.detailHead=v;this.updateActivityAnalysis();},{options:ids.map(value=>({value,label:data.heads[value]})),noDirty:true});
    if(this.detailHead){const h=this.detailHead;this.detailChart(parent,data.heads[h]+" · temperatures",points,[
      {name:"Room",get:p=>p.heads[h]?.room_f,color:"#22a68c"},{name:"Reported head temperature",get:p=>p.heads[h]?.head_current_f,color:"#83b7d3"},{name:"Reported setpoint",get:p=>p.heads[h]?.setpoint_f,color:"#e87930",step:true},{name:"Policy target",get:p=>p.heads[h]?.policy_f,color:"#906cce",step:true}],"°F");}
    this.activityHeatmap(parent,points,ids,data.heads);
    parent.append(node("h3","Recovery & command timeline"),node("small","Exact recorded command send/confirmation times (not five-minute estimates). Acknowledged setpoint steps are marked separately; pre-upgrade reason data is not reconstructed."));
    const confirmed=data.events.filter(v=>v.event_type==="confirmed"&&v.head===this.detailHead);
    if(confirmed.length)this.detailChart(parent,"Confirmed setpoint changes · "+data.heads[this.detailHead],confirmed.map(v=>({...v,ts:v.ts})),[{name:"Requested",get:p=>p.expected_f,color:"#906cce",step:true},{name:"Reported",get:p=>p.reported_f,color:"#e87930",step:true}],"°F");
    const table=node("table"),heading=node("tr");["Time","Head","Event","Trigger","Requested → reported"].forEach(t=>heading.append(node("th",t)));table.append(heading);
    for(const v of data.events.filter(v=>!this.detailHead||v.head===this.detailHead).slice(-150).reverse()){const tr=node("tr");[when(v.ts),v.name||v.head,titleCase(v.event_type),titleCase(v.trigger||"unknown"),fmtF(v.expected_f)+" → "+fmtF(v.reported_f)].forEach(t=>tr.append(node("td",t)));table.append(tr);}
    const scroll=node("div",null,"scroll");scroll.append(table);parent.append(scroll);
    if(!data.events.length)parent.append(node("p","No command events recorded. Events become available after the next telemetry flush.","muted"));
    parent.append(this.btn("Export inspection CSV",()=>{const header=["timestamp","head","mode","action","room_f","setpoint_f","policy_f","head_current_f","deficit_f","active_count","combined_deficit_f","outdoor_f","interval_w","power_w","occupied","humidity"];const lines=[header];for(const p of points)for(const [id,h] of Object.entries(p.heads))lines.push([new Date(p.ts*1000).toISOString(),data.heads[id],h.mode,h.action,h.room_f,h.setpoint_f,h.policy_f,h.head_current_f,h.deficit_f,p.active_count,p.combined_deficit_f,p.outdoor_f,p.interval_w,p.power_w,h.occupied,h.humidity]);this.downloadCSV("climate-manager-inspection.csv",lines);}));
    parent.append(this.btn("Export command timeline CSV",()=>this.downloadCSV("climate-manager-commands.csv",[["timestamp","head","event","trigger","before_f","expected_f","reported_f","room_f","attempt"],...data.events.map(v=>[new Date(v.ts*1000).toISOString(),v.name||v.head,v.event_type,v.trigger,v.before_f,v.expected_f,v.reported_f,v.room_f,v.attempt])])));
  }
  downloadCSV(name,rows){
    const text=rows.map(row=>row.map(v=>{let q=String(v??"");if(typeof v==="string"&&/^[=+@-]/.test(q))q="'"+q;return '"'+q.replaceAll('"','""')+'"';}).join(",")).join("\n");
    const url=URL.createObjectURL(new Blob([text],{type:"text/csv"})),a=node("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  chartBase(parent,title,label){
    parent.append(node("h4",title));const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 720 200");svg.setAttribute("role","img");svg.setAttribute("aria-label",title);svg.classList.add("activity-scatter");
    const make=(tag,attrs,text,target=svg)=>{const e=document.createElementNS(svg.namespaceURI,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(text!=null)e.textContent=text;target.append(e);return e;};
    make("text",{x:8,y:14,class:"chart-text"},label);parent.append(svg);return {svg,make};
  }
  detailChart(parent,title,points,series,label,zero=false){
    const vals=points.flatMap(p=>series.map(s=>s.get(p))).filter(Number.isFinite);
    if(!vals.length){parent.append(node("h4",title),node("p","No measurements","muted"));return;}
    const {make,svg}=this.chartBase(parent,title,label),legend=node("div",null,"row");
    for(const s of series){const item=node("small","● "+s.name);item.style.color=s.color;legend.append(item);}parent.append(legend);
    const start=points[0].ts,end=Math.max(start+1,points.at(-1).ts),min=zero?0:Math.min(...vals),max=Math.max(min+0.1,...vals);
    const x=t=>55+(t-start)/(end-start)*650,y=v=>166-(v-min)/(max-min)*139;
    for(let i=0;i<=4;i++){let v=min+(max-min)*i/4,yy=y(v),tt=start+(end-start)*i/4;make("line",{x1:55,x2:705,y1:yy,y2:yy,class:"chart-grid"});make("text",{x:49,y:yy+4,"text-anchor":"end",class:"chart-text"},label==="W"?Math.round(v):v.toFixed(1));make("text",{x:x(tt),y:187,"text-anchor":i===0?"start":i===4?"end":"middle",class:"chart-text"},new Date(tt*1000).toLocaleString([], {month:"numeric",day:"numeric",hour:"numeric",minute:"2-digit"}));}
    for(const s of series){let path="",prior=null;for(const p of points){const v=s.get(p);if(!Number.isFinite(v)){prior=null;continue;}const px=x(p.ts),py=y(v);path+=prior===null?"M"+px+" "+py:s.step?"H"+px+"V"+py:"L"+px+" "+py;prior=v;}
      make("path",{d:path,fill:"none",stroke:s.color,"stroke-width":2});if(points.length<150||s.step)for(const p of points){const v=s.get(p);if(Number.isFinite(v)){const c=make("circle",{cx:x(p.ts),cy:y(v),r:2,fill:s.color});make("title",{},when(p.ts)+" · "+s.name+": "+v+(p.trigger?" · "+titleCase(p.trigger):""),c);}}}
  }
  demandScatter(parent,points){
    if(!points.length){parent.append(node("p","No stable intervals with both power and complete temperature deficits yet.","muted"));return;}
    const {make}=this.chartBase(parent,"Average power vs combined temperature deficit","W"),maxX=Math.max(1,...points.map(p=>p.combined_deficit_f)),maxY=Math.max(100,...points.map(p=>p.interval_w));const x=v=>55+v/maxX*650,y=v=>166-v/maxY*139;
    for(let i=0;i<=4;i++){const a=maxX*i/4,b=maxY*i/4;make("line",{x1:55,x2:705,y1:y(b),y2:y(b),class:"chart-grid"});make("text",{x:49,y:y(b)+4,"text-anchor":"end",class:"chart-text"},Math.round(b));make("text",{x:x(a),y:187,"text-anchor":"middle",class:"chart-text"},a.toFixed(1));}
    for(const p of points){const hue=(p.active_count*73)%360,c=make("circle",{cx:x(p.combined_deficit_f),cy:y(p.interval_w),r:3,fill:"hsl("+hue+" 65% 48%)",opacity:0.75});make("title",{},when(p.ts)+" · "+p.active_count+" active · "+p.combined_deficit_f+"°F deficit · "+p.interval_w+" W",c);}
    const legend=node("div",null,"row");for(const n of [...new Set(points.map(p=>p.active_count))].sort((a,b)=>a-b)){const el=node("small","● "+n+" active");el.style.color="hsl("+((n*73)%360)+" 65% 48%)";legend.append(el);}parent.append(legend,node("small","X: summed °F deficit at interval end. Color: reported active heads. Y: mean interval watts. Association, not causation or a compressor demand signal."));
  }
  activityHeatmap(parent,points,ids,names){
    if(!ids.length)return;
    parent.append(node("h4","Reported activity timeline · all heads"));const scroll=node("div",null,"scroll");const t=node("table");const color={heating:"#e87930",cooling:"#2589db",active:"#e87930",idle:"#9ca3af",off:"#536174",other:"#8d6cc2",unknown:"#c9c9c9"};const stride=Math.max(1,Math.ceil(points.length/96));
    for(const id of ids){const r=node("tr");r.append(node("td",names[id]));for(let i=0;i<points.length;i+=stride){const p=points[i],h=p.heads[id],cell=node("td");cell.style.background=color[h?.activity==="active"?h.action:h?.activity||"unknown"];cell.style.minWidth="7px";cell.style.padding="2px";cell.title=when(p.ts)+" · "+(h?.action||"unknown")+" · setpoint "+fmtF(h?.setpoint_f);r.append(cell);}t.append(r);}scroll.append(t);parent.append(scroll,node("small","Orange = heating · blue = cooling · gray = idle · dark = off · purple = other · light gray = unknown. "+(stride>1?"Displayed every "+stride+" samples; short transitions may be skipped.":"Five-minute snapshots.")));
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
        for(const k of ["compressor_running_w","compressor_low_w","compressor_high_w"])this.field(g,SETTINGS[k][0]+" (blank = global)",p[k]??"",v=>p[k]=v===""?null:Number(v),{help:SETTINGS[k][1]});
        const last=this.data.pumps.find(x=>x.id===p.id);d.append(node("small",last?.outdoor_source?"Last saved source: "+last.outdoor_source:"Outdoor source is resolved after saving assignments."));
        d.append(node("p","Connected heads: "+(n.map(h=>h.name).join(", ")||"None")));
        d.append(this.btn("Delete heat pump",()=>{if(c.heads.some(h=>h.pump===p.id)){this.error="Reassign its heads before deleting.";this.render();return;}c.pumps=c.pumps.filter(q=>q.id!==p.id);this.mark();this.render();},"danger"));
      });
    }
    const assign=this.section(parent,"Head assignments","Assign individual heads or select multiple rows for bulk mapping. The displayed relationships are the current draft; Save changes commits them.");
    this.assignmentTable(assign);
    this.mappingMigration(parent);
    const unit=this.section(parent,"Indoor head units","Expand a head to configure sensors, room and policy. New heads are disabled until explicitly enabled.");
    const add=node("div",null,"row");let candidate="";
    this.picker(add,"New head unit","",[{label:"Choose a climate entity",value:""},...this.entityOpts("climate").slice(1).filter(o=>!c.heads.some(h=>h.entity_id===o.value))],v=>{candidate=v;addBtn.disabled=!v;});
    const addBtn=this.btn("+ Add head",()=>{if(!candidate)return;const e=this.inv(candidate);const base=e.entity_id.replace(/^climate\./,"").replace(/_climate$/,"");const exists=x=>this.inventoryIndex.has(x)?x:"";
      const h={id:id("head"),name:e.name,entity_id:e.entity_id,profile:c.profiles[0]?.id||"",pump:"",floor:"",area_id:"",enabled:false,temperature_entity:"",humidity_entity:"",temperature_push_action:"auto",humidity_push_action:"auto",legacy_aliases:false,internal_entity:exists("binary_sensor."+base+"_internal_sensor"),standby_entity:exists("binary_sensor."+base+"_standby"),defrost_entity:exists("binary_sensor."+base+"_defrost"),preheat_entity:exists("binary_sensor."+base+"_preheat"),occupancy_entities:[],occupancy_approved:false,cover_entities:[],opening_entities:[],overrides:{}};
      c.heads.push(h);this.expanded.add("head:"+h.id);this.mark();this.render();
    },"primary");addBtn.disabled=true;add.append(addBtn,this.btn("Rediscover room sensors",()=>this.run(async()=>{this.accept(await this.ws("rediscover"),false);this.notice="Discovery refreshed. Your draft is retained."})));unit.append(add);
    for(const h of c.heads){
      const title=h.name+" · "+(this.floor(h)||"No floor")+" · "+(c.pumps.find(p=>p.id===h.pump)?.name||"Unassigned pump");
      this.lazy(unit,title,"head:"+h.id,d=>this.headFields(d,h));
    }
  }
  mappingMigration(parent){
    const data=this.data.legacy_migration;if(!data)return;
    const sec=this.section(parent,"Legacy mapping migration","Import existing alias associations before disabling the old integration. No entities are deleted or reassigned automatically.");
    this.lazy(sec,"Review mappings and alias ownership","legacy-migration",d=>{
      const t=node("table"),header=node("tr");header.append(...["Head / measurement","Existing alias","Physical source","Alias ownership"].map(x=>node("th",x)));t.append(header);
      for(const h of this.draft.heads)for(const kind of ["temperature","humidity"]){
        const a=data.heads?.[h.id]?.[kind];if(!a)continue;
        const row=node("tr");row.append(node("td",h.name+" · "+titleCase(kind)),node("td",a.alias),node("td",(h[kind+"_entity"]||a.legacy_source||"Unresolved")+(a.disagreement?" · Differs from existing alias":"")),node("td",titleCase(a.claim)+(a.live_state!=null?" · "+a.live_state:"")));t.append(row);
      }
      const wrap=node("div",null,"scroll");wrap.append(t);d.append(wrap);
      for(const a of data.unmatched||[])d.append(node("p","Unmatched alias: "+a.alias+" → "+a.source+" · Add the corresponding head before retiring the old integration.","warning-box"));
      d.append(this.btn("Import missing physical mappings",()=>{
        let n=0;for(const h of this.draft.heads)for(const kind of ["temperature","humidity"]){const a=data.heads?.[h.id]?.[kind],k=kind+"_entity";if(!h[k]&&a?.legacy_source){h[k]=a.legacy_source;n++;}}
        if(n)this.mark();this.notice=n+" physical mappings imported into draft; review and save.";this.render();
      },"primary"));
      d.append(this.btn("Stage legacy aliases for mapped heads",()=>{
        if(!window.confirm("Enable compatibility aliases for mapped heads? Existing alias owners are not changed; aliases will be created only when the exact IDs are free. Review all conflicts first."))return;
        let n=0;for(const h of this.draft.heads){if((h.temperature_entity||h.humidity_entity)&&!h.legacy_aliases&&!["temperature","humidity"].some(k=>data.heads?.[h.id]?.[k]?.legacy_source&&data.heads[h.id][k].legacy_source!==h[k+"_entity"])){h.legacy_aliases=true;n++;}}
        if(n)this.mark();this.notice=n+" heads staged. Save changes, then follow the migration guide before retiring the old integration.";this.render();
      }));
    });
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
    for(const kind of ["temperature","humidity"]){
      const k=kind+"_entity",m=this.data.resolved_mappings?.[h.id]?.[kind],auto=this.data.legacy_migration?.heads?.[h.id]?.[kind]?.legacy_source;
      const opts=this.entityOpts("sensor",e=>kind==="temperature"?e.device_class==="temperature"||["°C","°F"].includes(e.unit):e.device_class==="humidity",kind).slice(1);
      const options=[{value:"",label:auto?"Automatic · "+(this.inv(auto).name||auto):"Automatic · no mapping found"},...opts];
      this.field(g,"Physical room "+kind,h[k]||"",v=>h[k]=v,{options,search:true,refresh:true,help:"Shared by policy and both delivery methods. Saved source: "+(m?.source_entity||"Not resolved")});
    }
    for(const [k,label] of [["rated_heat_btu_h","Rated heating BTU/h"],["rated_cool_btu_h","Rated cooling BTU/h"]])this.field(g,label+" (optional)",h[k]??"",v=>h[k]=v===""?null:Number(v),{help:"Nameplate capacity. Not a measurement of actual heat output; used only for optional demand weighting."});
    const link=this.data.esphome_links?.[h.id]||{},selector=link.selector;
    const relay=this.section(d,"ESPHome sensor delivery","Manual source selection is independent of sensor delivery and climate setpoints.");
    relay.append(node("p",link.node?"ESPHome node: "+link.node+" · "+(Object.values(link.available||{}).some(Boolean)?"API capable":"Report actions not registered")+(link.shared_node?" · Ambiguous: multiple heads share this node":""):"ESPHome device not verified yet. Save a newly added head or refresh after its device connects.",link.node&&!link.shared_node?"muted":"warning-box"));
    if(selector){
      const options=selector.options.map(value=>({value,label:value}));
      this.field(relay,"Temperature source on device",selector.selected,v=>{
        if(this.dirty){this.error="Save or discard configuration changes before changing the device temperature source.";this.render();return;}
        const delivery=this.data.sensor_delivery?.[h.id]?.temperature;
        if(!window.confirm("Change "+h.name+" temperature source to "+v+"?"+(v==="API-based Room Temperature"&&delivery?.status!=="delivering"?" API delivery is not confirmed; the device may fall back to its internal sensor.":""))){this.render();return;}
        this.run(async()=>{this.accept(await this.ws("select_temperature_source",{head_id:h.id,option:v}),true);this.notice="Source selection requested. Refresh to verify the device state.";});
      },{options,noDirty:true,disabled:this.dirty||["unknown","unavailable",null].includes(selector.selected),help:"Changes the device immediately after confirmation. Not staged by Save changes."});
    }else relay.append(node("p",link.selector_ambiguous?"Multiple temperature source selectors found; use the device page.":"Temperature source selector not discovered.","muted"));
    relay.append(node("p","Internal sensor: "+(link.internal==="on"?"Active":link.internal==="off"?"Inactive":"Unknown"),link.internal==="on"?"warning-box":"muted"));
    this.field(relay,"Enable sensor delivery for this head",h.sensor_push_enabled||false,v=>{h.sensor_push_enabled=v;if(v&&!h.temperature_push_action&&!h.humidity_push_action){h.temperature_push_action="auto";h.humidity_push_action="auto";}},{type:"checkbox",refresh:true,help:"Independent of climate management. Only verified fresh Zigbee reports are sent."});
    const selectedAPI=selector?.selected==="API-based Room Temperature";
    if(selectedAPI&&(!h.sensor_push_enabled||!c.settings.sensor_push_master||c.operating_mode==="paused"))relay.append(node("p","API-based source selected but delivery is disabled or paused. Internal fallback may occur.","warning-box"));
    else if(selector&&!selectedAPI&&h.sensor_push_enabled&&c.settings.sensor_push_master)relay.append(node("p","API delivery is enabled but the API-based temperature source is not selected.","warning-box"));
    for(const kind of ["temperature","humidity"]){
      const k=kind+"_push_action",expected=link.expected?.[kind]||"",selected=h[k]||"";
      const options=[{value:"auto",label:"Auto-discover"+(expected?" · "+expected:"")},{value:"",label:"Do not send this measurement"}];
      if(expected)options.push({value:expected,label:expected+(link.available?.[kind]?"":" (unavailable)")});
      if(selected&&selected!=="auto"&&selected!==expected)options.push({value:selected,label:"Invalid previous selection · "+selected});
      this.field(relay,titleCase(kind)+" report action",selected,v=>h[k]=v,{options,refresh:true,help:"Only the action registered by this ESPHome node can deliver."});
      const m=this.data.resolved_mappings?.[h.id]?.[kind];
      relay.append(node("p","Physical source: "+(h[kind+"_entity"]||m?.source_entity||"Not mapped")+" · Report age "+ageLabel(m?.age_minutes),"muted"));
      const r=this.data.sensor_delivery?.[h.id]?.[kind];
      if(r)relay.append(node("p",titleCase(kind)+": "+titleCase(r.status)+" · Limit "+ageLabel(r.freshness_limit_minutes)+" · Last successful call "+(r.last_success?when(r.last_success):"Never")+(r.last_value==null?"":" · "+r.last_value+" "+r.unit)+(r.error?" · "+r.error:""),"muted"));
    }
    const legacy=this.section(d,"Legacy sensor aliases","Opt in only after saving physical mappings. Existing entities will not be overwritten; see migration preview.");
    this.field(legacy,"Publish legacy numeric aliases",h.legacy_aliases||false,v=>h.legacy_aliases=v,{type:"checkbox",help:"Use the same physical mapping as API delivery. An old owner must first release the exact entity IDs."});
    for(const kind of ["temperature","humidity"]){const a=this.data.legacy_migration?.heads?.[h.id]?.[kind];if(a)legacy.append(node("p",a.alias+" · "+titleCase(a.claim)+(a.disagreement?" · Mapping differs from legacy alias":""),a.disagreement?"warning-box":"muted"));}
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
    this.lazy(parent,"Inherited settings / overrides","override:"+obj.id,d=>{const keys=["ramp_enabled","ramp_threshold_f","ramp_step_f","ramp_interval_minutes","ramp_max_minutes","ramp_allow_internal","stale_minutes","humidity_stale_minutes","activity_stale_minutes","report_gap_warning_minutes","occupancy_grace_minutes","manual_duration_minutes","manual_next_schedule","manual_detection","manual_reset_expiry","sensor_push_interval_seconds","sensor_push_freshness_minutes","sensor_push_on_report","confirmation_tolerance_f","confirmation_timeout_seconds","command_retry_count","command_retry_seconds","command_cooldown_minutes","command_cooldown_retries","per_head_spacing_seconds","manual_echo_minutes","ramp_strategy","ramp_reached_tolerance_f"];
    for(const k of keys){
      const profile=this.draft.profiles.find(p=>p.id===obj.profile);const inherited=profile?.overrides?.[k]??this.draft.settings[k];const set=Object.hasOwn(obj.overrides||{},k);const row=node("div",null,"row");
      this.field(row,SETTINGS[k][0]+" · "+(set?"Override":"Inherited"),set?obj.overrides[k]:inherited,v=>{obj.overrides??={};obj.overrides[k]=v;},{type:typeof inherited==="boolean"?"checkbox":"number",...(k==="ramp_strategy"?{options:RAMP_OPTIONS}:{}),step:"any",help:SETTINGS[k][1],refresh:true});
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
    s.append(this.btn("Deactivate all schedules",()=>{if(window.confirm("Deactivate all Special Schedules?"))this.action("deactivate_all_schedules");}));
    const now=Date.now()/1000, status=p=>{const r=this.data.runtime.specials[p.id];if(!r||r.end!=null&&r.end<=now)return "Inactive";if(r.start>now)return "Upcoming";if(!p.states.includes(this.data.home_state))return "Suspended";return "Active";};
    for(const group of ["Active","Suspended","Upcoming","Inactive"]){
      const schedules=c.specials.filter(p=>status(p)===group);if(!schedules.length)continue;s.append(node("h3",group+" · "+schedules.length));
      for(const p of schedules)this.lazy(s,({Active:"● ",Upcoming:"◷ ",Suspended:"Ⅱ ",Inactive:"○ "})[group]+p.name,"special:"+p.id,d=>{
      const run=this.data.runtime.specials[p.id],last=this.data.runtime.special_history?.[p.id];
      if(run)d.append(node("p",group+" · "+when(run.start)+" → "+when(run.end),group==="Active"?"warning-box":"muted"));
      if(last)d.append(node("small","Last activity: "+titleCase(last.status)+" · "+when(last.activated_at||last.ended||last.start)));
      if(group==="Active"){const eligible=c.heads.filter(h=>h.enabled&&p.profiles.includes(h.profile)),wins=eligible.filter(h=>this.data.status[h.id]?.special_id===p.id);d.append(node("p",wins.length+" of "+eligible.length+" eligible managed heads currently use this schedule. Other eligible schedules or manual overrides may supersede it.","muted"));}
      this.field(d,"Name",p.name,v=>p.name=v);this.field(d,"Icon (MDI name)",p.icon||"mdi:calendar-star",v=>p.icon=v,{help:"Configurable identifier for future dashboard cards."});
      this.selectMulti(d,"Affected climate profiles",p.profiles,c.profiles.map(x=>({label:x.name,value:x.id})),v=>p.profiles=v);
      this.selectMulti(d,"Eligible Home States",p.states,Object.entries(c.home_options).map(([value,label])=>({value,label})),v=>p.states=v);
      const gr=node("div",null,"grid");this.field(gr,"Priority",p.priority,v=>p.priority=v,{type:"number",min:0,max:1000,help:"Highest eligible priority wins."});this.field(gr,"Default duration (minutes)",p.default_minutes,v=>p.default_minutes=v,{type:"number",min:0,help:"0 means no expiry."});d.append(gr);this.tempTable(d,p,c.periods,false);
      const controls=node("div",null,"grid");d.append(controls);const draft={start:"",expiry:"",minutes:p.default_minutes,mode:"duration"};
      const preview=node("p",null,"muted");const update=()=>{const start=draft.start?new Date(draft.start).getTime()/1000:Date.now()/1000;const end=draft.mode==="indefinite"?null:draft.mode==="expiry"?new Date(draft.expiry).getTime()/1000:draft.minutes===0?null:start+draft.minutes*60;preview.textContent="Starts "+when(start)+" · ends "+(Number.isFinite(end)?when(end):end===null?"Indefinite":"Choose expiry");};
      this.field(controls,"Start (blank = now)",draft.start,v=>{draft.start=v;update();},{type:"datetime-local",noDirty:true});
      this.field(controls,"Expiry method",draft.mode,v=>{draft.mode=v;update();},{options:[{value:"duration",label:"Duration"},{value:"expiry",label:"Specific expiry"},{value:"indefinite",label:"Indefinite"}],noDirty:true});
      this.field(controls,"Activation duration (minutes)",draft.minutes,v=>{draft.minutes=v;update();},{type:"number",min:0,noDirty:true});
      this.field(controls,"Specific expiry",draft.expiry,v=>{draft.expiry=v;update();},{type:"datetime-local",noDirty:true});d.append(preview);update();
      const row=node("div",null,"row");row.append(this.btn(run?"Replace activation":"Activate / schedule",()=>{const start=draft.start?new Date(draft.start).getTime()/1000:Date.now()/1000;const args={special_id:p.id,start,duration_minutes:draft.mode==="indefinite"?0:draft.minutes};if(draft.mode==="expiry"){const end=new Date(draft.expiry).getTime()/1000;if(!Number.isFinite(end)||end<=start){preview.textContent="Choose a valid expiry after start.";return;}args.end=end;}this.action("activate_special_schedule",args);}));
      if(run){row.append(this.btn("Deactivate",()=>this.action("deactivate_special_schedule",{special_id:p.id})));if(run.end!=null)row.append(this.btn("Extend by duration above",()=>this.action("extend_special_schedule",{special_id:p.id,duration_minutes:draft.minutes})));}
      row.append(this.btn("Duplicate",()=>{const q=clone(p);q.id=id("special");q.name=p.name+" copy";c.specials.push(q);this.mark();this.render();}),this.btn("Delete",()=>{if(window.confirm("Delete this Special Schedule configuration?")){c.specials=c.specials.filter(x=>x.id!==p.id);this.mark();this.render();}},"danger"));d.append(row);});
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
        for(const k of match){const [label,help]=SETTINGS[k],v=c.settings[k];const item=node("div");this.field(item,label,v,n=>c.settings[k]=n,{type:typeof v==="boolean"?"checkbox":"number",...(k==="ramp_strategy"?{options:RAMP_OPTIONS}:{}),step:"any",help,disabled:["notification_enabled","adaptive_recovery_enabled","demand_management_enabled"].includes(k)});grid.append(item);}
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
    if(this.simResult){for(const r of this.simResult.decisions){const d=node("div",null,"card");d.append(node("strong",r.name),node("p",(r.desired_f==null?"No change":r.desired_f+"°F")+" · "+r.reason));if(r.recovery_preview)d.append(node("small","First recovery step: "+fmtF(r.recovery_preview.next_f)+" · "+titleCase(r.recovery_preview.trigger||"unknown")+" (before equipment rounding)"));s.append(d);}}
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
    inp.onchange=async()=>{try{if(!inp.files.length)return;const f=inp.files[0];if(f.size>2000000)throw Error("Configuration file is too large");const draft=JSON.parse(await f.text());if(draft.schema!==1||!["heads","pumps","profiles","specials","periods"].every(k=>Array.isArray(draft[k]))||!draft.settings)throw Error("Unsupported configuration format");draft.settings.humidity_stale_minutes??=120;draft.settings.activity_stale_minutes??=90;draft.settings.report_gap_warning_minutes??=61;draft.settings.sensor_push_master=false;draft.settings.sensor_push_interval_seconds??=60;draft.settings.sensor_push_freshness_minutes??=75;draft.settings.sensor_push_on_report??=true;for(const [k,v] of Object.entries(this.data.config.settings))draft.settings[k]??=v;for(const h of draft.heads){h.sensor_push_enabled=false;h.legacy_aliases=false;}incoming=draft;filename=f.name;show();}catch(e){preview.replaceChildren(node("div",e.message,"error"));}};
    for(const h of [...this.data.history].reverse()){const row=node("div",null,"row");row.append(node("span","Revision "+h.revision+" · "+when(h.saved_at)),this.btn("Restore in Monitor Only",()=>{if(this.dirty){this.error="Save or discard the draft first.";this.render();return;}if(window.confirm("Restore this configuration revision in Monitor Only?"))this.run(async()=>{this.data=await this.ws("restore",{revision:h.revision,current_revision:this.data.config.revision});this.draft=clone(this.data.config);this.dirty=false;this.notice="Revision restored."});}));b.append(row);}
    const hist=this.section(parent,"Decision history","Recent recorded decisions; flushed at each five-minute telemetry interval.");
    hist.append(this.btn("Load last 7 days",()=>this.run(async()=>{this.history=(await this.ws("history",{days:7})).decisions;})));
    for(const h of this.history){const row=node("div",null,"card");row.append(node("strong",(h.name||h.head)+" · "+when(h.ts)),node("p",h.event_type?titleCase(h.event_type)+" · "+fmtF(h.before_f)+" → "+fmtF(h.expected_f)+" · reported "+fmtF(h.reported_f)+" · "+titleCase(h.trigger||"unknown"):(h.desired_f??"—")+"°F · "+h.reason+" · "+h.runtime_status));hist.append(row);}
  }
  illustratedHelp(parent){
    const s=this.section(parent,"Illustrated user guide","Explore the actual Climate Manager layouts using safe example data. Numbered markers correspond to the explanations below each screen. These are read-only examples, not your equipment or live readings.");
    const search=node("input");search.type="search";search.placeholder="Search the guide (e.g. ramp, stale, power)";search.setAttribute("aria-label","Search illustrated help");
    const selector=node("select");selector.setAttribute("aria-label","Guide chapter");
    const toolbar=node("div",null,"guide-toolbar");toolbar.append(search,selector);s.append(toolbar);
    const content=node("div");s.append(content);
    let filtered=GUIDE_TOPICS,selected=this.helpTopic||"home";
    const draw=()=>{
      content.replaceChildren();const topic=filtered.find(t=>t.id===selected);
      if(!topic){content.append(node("p","No matching guide chapters. Try a different search.","muted"));return;}
      this.helpTopic=topic.id;
      const heading=node("div",null,"row");heading.append(node("small",topic.tab+" · "+(GUIDE_TOPICS.indexOf(topic)+1)+" / "+GUIDE_TOPICS.length),node("div",null,"grow"));
      const index=filtered.indexOf(topic);
      for(const [text,pos] of [["Previous",index-1],["Next",index+1]]){
        const b=this.btn(text,()=>{selected=filtered[pos].id;selector.value=selected;draw();});b.disabled=pos<0||pos>=filtered.length;heading.append(b);
      }
      content.append(heading,node("h3",topic.title),node("p","Illustrated example · sample readings · controls are inactive","guide-caption"));
      try{const example=guideScreen(topic);content.append(example.screen);if(example.missing.length)content.append(node("small","Some markers are unavailable in this layout; all definitions are listed below."));}
      catch(e){content.append(node("p","Example layout unavailable. See the definitions below.","muted"));}
      content.append(node("h3","Numbered reference"));
      const list=node("div",null,"guide-notes");
      topic.marks.forEach(([, ,label,explanation],i)=>{
        const item=node("div",null,"guide-note"),body=node("div");
        body.append(node("h4",label),node("p",explanation));item.append(node("span",i+1,"guide-number"),body);list.append(item);
      });content.append(list);
    };
    const filter=()=>{
      const words=search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
      filtered=GUIDE_TOPICS.filter(t=>words.every(w=>(t.title+" "+t.tab+" "+t.marks.map(m=>m.slice(2).join(" ")).join(" ")).toLowerCase().includes(w)));
      selector.replaceChildren(...filtered.map(t=>{const o=node("option",t.title);o.value=t.id;return o;}));
      if(!filtered.some(t=>t.id===selected))selected=filtered[0]?.id||"";
      selector.disabled=!filtered.length;selector.value=selected;draw();
    };
    search.oninput=filter;selector.onchange=()=>{selected=selector.value;draw();};filter();
    const dict=this.section(parent,"Complete settings reference","All controller settings, grouped as in Settings. Defaults below are release defaults, not your saved values. Profile and head overrides take precedence where supported. Reserved features do not control equipment.");
    const defaults=GUIDE_SETTING_DEFAULTS;
    for(const [title,description,keys] of SETTINGS_GROUPS){
      const d=this.details(dict,title+" · "+keys.length);d.append(node("p",description,"muted"));
      for(const k of keys){const [label,help]=SETTINGS[k];const v=defaults[k];const values=typeof v==="boolean"?"On / Off":k==="ramp_strategy"?RAMP_OPTIONS.map(o=>o.label).join(" / "):(GUIDE_SETTING_BOUNDS[k]?GUIDE_SETTING_BOUNDS[k].join("–")+(["command_retry_count","command_cooldown_retries"].includes(k)?" (whole number)":""):"Numeric value");
        const def=typeof v==="boolean"?(v?"On":"Off"):k==="ramp_strategy"?(RAMP_OPTIONS.find(o=>o.value===v)?.label||v):v;
        d.append(node("h4",label),node("small","Values: "+values+" · Default: "+def),node("p",help));
      }
    }
  }

  help(parent){
    this.illustratedHelp(parent);
    const s=this.section(parent,"Commissioning checklist","Commissioning release. Stay in Monitor Only until the policy decisions and actual equipment metadata have been reviewed.");
    for(const x of ["Configure each outdoor heat pump and SPAN sensors.","Add head entities, assign profiles/floors/pumps and verify physical temperature sensors.","Import your private policy JSON or edit the starter schedules.","Observe Monitor Only across a complete daily cycle.","Enable one head only; disable competing setpoint automations before Managed.","Verify setpoint rounding, manual override behavior, startup and missing-data behavior."])s.append(node("p","• "+x));
    const g=this.section(parent,"Glossary","All temperatures in policy configuration are °F, independent of Home Assistant display units.");
    for(const [a,b] of [["Home State","Active, Standby or Hibernate; chooses the normal policy."],["Profile","Reusable heating/cooling schedule and comfort settings."],["Special Schedule","Temporary eligible policy with start, expiry and priority."],["Desired temperature","Policy-resolved final target before equipment-specific rounding."],["Setpoint","Temperature currently requested of the head unit."],["Recovery","Incremental setpoint transition that increases demand."],["Monitor Only","No setpoint commands; preview policies and collect history. Explicit sensor delivery is independently enabled."],["Managed","Writes setpoints on configured, enabled heat/cool heads; never changes modes/power."],["Paused","No automatic setpoint or sensor delivery commands; telemetry continues if enabled."]])g.append(node("h4",a),node("p",b));
    const r=this.section(parent,"Release boundaries","Direct outdoor mode prioritization, native Decluttering Card Plus floor cards, alert delivery, adaptive recovery, demand management, thermal modeling and calendar integration remain future milestones. The current UI and API require administrator access.");r.append(node("p","No firmware changes required for existing numeric API delivery. The legacy alias migration is opt-in; keep the old mapping integration until the cutover is verified."));
  }
}
if(!customElements.get("climate-manager-panel-v051"))customElements.define("climate-manager-panel-v051",ClimateManagerPanel);
