"""Read-only historical correlation; never estimates per-head electrical energy."""
from collections import defaultdict
import json
from .telemetry import finite, reported_activity, interval_activity

def deficit(head):
    mode=head.get("mode")
    if mode=="off":return 0.0
    r,t=head.get("room_f"),head.get("setpoint_f")
    if mode not in ("heat","cool") or not finite(r) or not finite(t):return None
    return round(max(0,(t-r) if mode=="heat" else (r-t)),3)

def pump_detail(db,pump_id,start,end,reference_f=4):
    first=int(start)//300*300;last=int(end)//300*300
    pumps={ts:(rev,json.loads(raw)) for ts,rev,raw in db.execute(
        "SELECT ts,revision,data FROM samples WHERE kind='pump' AND id=? AND ts BETWEEN ? AND ?",(pump_id,first-300,last))}
    heads=defaultdict(dict);names={}
    for ts,ident,rev,raw in db.execute("SELECT ts,id,revision,data FROM samples WHERE kind='head' AND ts BETWEEN ? AND ?",(first-300,last)):
        h=json.loads(raw)
        if h.get("pump")!=pump_id:continue
        heads[ts][ident]=(rev,h);names[ident]=h.get("name") or h.get("entity_id") or ident
    events={}
    for ts,ident,raw in db.execute("SELECT ts,head,data FROM transitions WHERE ts BETWEEN ? AND ? AND head LIKE 'climate.%' ORDER BY ts",(first-300,end)):
        times,changes=events.setdefault(ident,([],[]));times.append(ts);changes.append(json.loads(raw))
    points=[];groups=defaultdict(lambda:{"intervals":0,"seconds":0,"energy_kwh":0.0})
    for ts in range(first,last+1,300):
        entry=pumps.get(ts);p=entry[1] if entry else {}
        hs=heads.get(ts,{});expected=p.get("head_ids",list(hs))
        complete=bool(hs) and entry is not None and set(expected)==set(hs) and all(rev==entry[0] for rev,_ in hs.values())
        per={};active=0;active_deficit=0.;total=0.;known=complete;active_known=complete;weighted=0.;capacity=0.;weighted_known=complete
        for ident,(_,h) in hs.items():
            kind=reported_activity(h);d=deficit(h)
            if kind=="unknown":active_known=False
            if kind=="active":active+=1;active_deficit+=d or 0
            if d is None:known=False
            else:total+=d
            cap=h.get("rated_heat_btu_h") if h.get("mode")=="heat" else h.get("rated_cool_btu_h") if h.get("mode")=="cool" else None
            if h.get("mode") in ("heat","cool"):
                if not finite(cap) or d is None:weighted_known=False
                else:capacity+=cap;weighted+=cap*min(1,d/reference_f)
            elif h.get("mode")!="off":weighted_known=False
            per[ident]={"action":h.get("hvac_action"),"mode":h.get("mode"),"activity":kind,"room_f":h.get("room_f"),"head_current_f":h.get("head_current_f"),"setpoint_f":h.get("setpoint_f"),"policy_f":h.get("desired_f"),"deficit_f":d,"occupied":h.get("occupied"),"humidity":h.get("humidity")}
        prior=pumps.get(ts-300);pb=prior[1] if prior else {}
        delta=p.get("interval_kwh");a=pb.get("sampled_at",ts-300);b=p.get("sampled_at",ts)
        duration=b-a if finite(a) and finite(b) else 0
        timing=60<=duration<=540 and ts-300<=a<ts and ts<=b<ts+300
        avg=round(delta*3600000/duration,1) if prior and timing and finite(delta) and delta>=0 and ts>start else None
        cls=interval_activity(prior,entry,heads.get(ts-300,{}),hs,events,a,b) if timing else "unknown"
        # Exclude intervals with an unknown head, any changed activity, or mismatched membership.
        stable=active_known and cls not in ("unknown","mixed") and all(reported_activity(h)!="unknown" for _,h in heads.get(ts-300,{}).values())
        if stable and avg is not None:
            g=groups[active];g["intervals"]+=1;g["seconds"]+=duration;g["energy_kwh"]+=delta
        points.append({"ts":ts,"power_w":p.get("power_w"),"interval_w":avg,"interval_kwh":delta if avg is not None else None,"outdoor_f":p.get("outdoor_f"),
          "active_count":active if active_known else None,"combined_deficit_f":round(total,3) if known else None,
          "active_deficit_f":round(active_deficit,3) if known and active_known else None,"demand_index":round(weighted/capacity*100,1) if weighted_known and capacity>0 else None,"stable":bool(stable),"activity":cls,"heads":per})
    recovery=[]
    for ts,ident,raw in db.execute("SELECT ts,head,data FROM decisions WHERE ts BETWEEN ? AND ? ORDER BY ts",(start,end)):
        v=json.loads(raw)
        if v.get("pump")==pump_id and v.get("event_type"):
            recovery.append({"ts":ts,"head":ident,**v});names.setdefault(ident,v.get("name",ident))
    return {"points":points,"reference_f":reference_f,"heads":names,"events":recovery[-3000:],"event_count":len(recovery),
            "by_active_count":[{"count":k,**v,"avg_w":round(v["energy_kwh"]*3600000/v["seconds"],1)} for k,v in sorted(groups.items())]}
