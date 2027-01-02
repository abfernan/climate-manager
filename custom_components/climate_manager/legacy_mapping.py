"""Staged, non-destructive migration of conventional numeric aliases."""
from .policy import number,to_f

KINDS=("temperature","humidity")

def alias_id(head,kind):
    base=head["entity_id"].removeprefix("climate.").removesuffix("_climate")
    return f"sensor.{base}_remote_{kind}"

def alias_unique_id(head,kind):
    return f"legacy-numeric-{alias_id(head,kind)}"

def existing_source(state, eid):
    s=state(eid)
    value=s.attributes.get("source_entity_id") if s else None
    return value if isinstance(value,str) and value.startswith("sensor.") and value!=eid else None

def claim_status(head,kind,registry,state,domain):
    eid=alias_id(head,kind)
    entry=registry.async_get(eid)
    uid=alias_unique_id(head,kind)
    current=registry.async_get_entity_id("sensor",domain,uid)
    if current and current!=eid:return "wrong_entity_id"
    if entry:
        if entry.platform==domain and entry.unique_id==uid:
            return "owned" if state(eid) else "registered"
        return "conflict"
    if state(eid):return "conflict"
    return "ready"

def legacy_value(kind,s):
    if not s:return None
    value=number(s.state)
    if kind=="temperature":
        f=to_f(value,s.attributes.get("unit_of_measurement"))
        return (f-32)*5/9 if f is not None and 20<=f<=120 else None
    return value if value is not None and 0<=value<=100 and s.attributes.get("unit_of_measurement")=="%" else None

def migration_preview(heads,registry,state,domain):
    rows={}; claimed=set()
    for h in heads:
        row={}
        for k in KINDS:
            eid=alias_id(h,k);claimed.add(eid)
            source=existing_source(state,eid)
            live=state(eid)
            explicit=h.get(k+"_entity") or None
            row[k]={"alias":eid,"legacy_source":source,"explicit":explicit,"resolved":explicit or source,
                    "claim":claim_status(h,k,registry,state,domain),
                    "live_state":live.state if live else None,
                    "disagreement":bool(source and explicit and source!=explicit)}
        rows[h["id"]]=row
    unmatched=[]
    for e in registry.entities.values():
        if e.domain=="sensor" and e.platform!=domain and e.entity_id not in claimed and e.entity_id.endswith(("_remote_temperature","_remote_humidity")):
            source=existing_source(state,e.entity_id)
            if source:unmatched.append({"alias":e.entity_id,"source":source})
    return {"heads":rows,"unmatched":sorted(unmatched,key=lambda r:r["alias"])}
