"""Resolve ESPHome actions and selectors from the owning registered device.

No guessed entity-prefix action ownership: the ESPHome config entry's live
DeviceInfo is the authority. An unavailable entry stays unverified.
"""
import re

KINDS=("temperature","humidity")

def resolve_node(entity, entry):
    if not entity or getattr(entity,"platform",None)!="esphome" or not getattr(entity,"device_id",None):
        return None
    if not entry or getattr(entry,"domain",None)!="esphome" or getattr(entry,"entry_id",None)!=entity.config_entry_id:
        return None
    info=getattr(getattr(entry,"runtime_data",None),"device_info",None)
    name=getattr(info,"name",None)
    return name.replace("-","_") if isinstance(name,str) and re.fullmatch(r"[a-z0-9_-]+",name) else None

def action_for(node,kind):
    return f"esphome.{node}_report_{kind}" if node and kind in KINDS else ""

def select_candidates(entity, entries, state):
    if not entity or not getattr(entity,"device_id",None):return []
    found=[]
    for e in entries:
        if (e.domain!="select" or e.platform!="esphome" or e.device_id!=entity.device_id
            or e.config_entry_id!=entity.config_entry_id or getattr(e,"disabled_by",None)):continue
        s=state(e.entity_id)
        options=s.attributes.get("options",[]) if s else []
        if not isinstance(options,list) or not all(isinstance(x,str) for x in options):options=[]
        name=str(getattr(e,"original_name","") or "").strip().lower()
        if name=="temperature source" or (e.entity_id.endswith("_temperature_source") and "Internal" in options):
            found.append({"entity_id":e.entity_id,"selected":s.state if s else None,"options":options})
    return found

def action_resolution(h,kind,link):
    selection=h.get(kind+"_push_action","")
    expected=link.get("expected",{}).get(kind,"")
    wanted=expected if selection=="auto" else selection
    if selection=="auto" and not expected:return "",False,"device_unverified"
    if not wanted:return "",False,"action_not_configured"
    if not expected:return wanted,False,"device_unverified"
    if wanted!=expected:return wanted,False,"action_wrong_device"
    if link.get("shared_node"):return wanted,False,"ambiguous_device"
    return wanted,True,None
