"""Pure command acknowledgement/retry lifecycle; no hardware access."""
from .policy import command_confirmed

BUSY={"pending","retry_wait","cooldown","held"}

def attempted(previous, now, mode, expected_f, native, before_f, plan, target_f, prefs):
    previous=previous or {}
    retry=previous.get("phase") in ("retry_wait","cooldown")
    batch=previous.get("batch",0)+(1 if previous.get("phase")=="cooldown" else 0) if retry else 0
    attempts=previous.get("attempt",0)+1 if previous.get("phase")=="retry_wait" else 1
    return {"phase":"pending","mode":mode,"expected_f":expected_f,"native":native,"before_f":previous.get("before_f",before_f) if retry and previous.get("expected_f")==expected_f else before_f,
            "reported_f":before_f,"sent_at":now,"deadline":now+prefs["confirmation_timeout_seconds"],
            "attempt":attempts,"batch":batch,"trigger":plan.get("trigger"),"plan":plan,
            "target_f":target_f,"tolerance_f":prefs["confirmation_tolerance_f"]}

def failed(record,now,prefs,reason):
    out={**record,"failure":reason,"failed_at":now}
    if record["attempt"]<=prefs["command_retry_count"]:
        return {**out,"phase":"retry_wait","retry_at":now+prefs["command_retry_seconds"]}
    if record["batch"]<prefs["command_cooldown_retries"]:
        return {**out,"phase":"cooldown","retry_at":now+prefs["command_cooldown_minutes"]*60}
    return {**out,"phase":"held","retry_at":None}

def observe(record,now,mode,current,prefs):
    """Late matching acknowledgements are valid even after entering a hold."""
    if not record:return None,None
    phase=record.get("phase")
    if phase not in BUSY:return record,None
    record={**record,"reported_f":current}
    if mode!=record.get("mode") and mode not in ("unavailable","unknown"):
        return {**record,"phase":"cancelled","cancelled_at":now,"failure":"mode_changed"},"cancelled"
    # An unchanged pre-command reading cannot acknowledge a small intended move.
    changed = not command_confirmed(current,record.get("before_f"),1e-6)
    exact = command_confirmed(current,record.get("expected_f"),1e-6)
    if mode==record.get("mode") and (changed or exact) and command_confirmed(current,record.get("expected_f"),prefs["confirmation_tolerance_f"]):
        return {**record,"phase":"confirmed","confirmed_at":now,"retry_at":None},"confirmed"
    if phase=="pending" and now>=record["deadline"]:
        return failed(record,now,prefs,"confirmation_timeout"),"confirmation_timeout"
    return record,None

def safe_to_detect_override(record,now,last_command,prefs,context_owned=False):
    if context_owned:return False
    if record and record.get("phase") in BUSY:return False
    return now-last_command>=prefs["manual_echo_minutes"]*60

def eligible_at(record,now,last_head,last_global,prefs,group_spacing):
    phase=(record or {}).get("phase")
    if phase in ("pending","held"):return None
    due=max(now,last_head+prefs["per_head_spacing_seconds"],last_global+group_spacing)
    if phase in ("retry_wait","cooldown"):due=max(due,record["retry_at"])
    return due
