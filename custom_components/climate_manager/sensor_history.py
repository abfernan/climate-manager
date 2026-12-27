"""Bounded, passive session statistics for actual Zigbee measurement reports."""
from collections import deque
from math import ceil, isfinite
from statistics import median
from .freshness import epoch

WINDOW=86400
MAX_POINTS=20000
MAX_CHANNELS=1000

class SensorHistory:
    def __init__(self,started):
        self.started=started
        self.channels={}

    def channel(self,key):
        if key not in self.channels:
            if len(self.channels)>=MAX_CHANNELS:return None
            self.channels[key]={"last":None,"intervals":deque(maxlen=MAX_POINTS),
                                "events":deque(maxlen=MAX_POINTS),"samples":deque(maxlen=MAX_POINTS)}
        return self.channels[key]

    @staticmethod
    def trim(q,now):
        while q and q[0][0]<now-WINDOW:q.popleft()

    def report(self,data,now):
        try:
            key=(str(data["ieee"]),int(data["endpoint"]),data["measurement"])
            if key[2] not in ("temperature","humidity"):return
            ts=epoch(data["received_at"])
            count=int(data["valid_report_count"])
            if ts is None or ts>now+5 or ts<self.started-1 or count<0:return
        except (KeyError,ValueError,TypeError,OverflowError):return
        c=self.channel(key)
        if c is None:return
        valid=data.get("valid") is True
        if c["events"] and ts<=c["events"][-1][0]:return
        c["events"].append((ts,valid))
        if valid:
            last=c["last"]
            if last and count==last[1]+1:
                gap=ts-last[0]
                # Only consecutive observed events, not intervals spanning reloads.
                if gap>=0:c["intervals"].append((ts,gap))
            c["last"]=(ts,count)
        for k in ("events","intervals","samples"):self.trim(c[k],now)

    def sample(self,key,now,fresh):
        c=self.channel(key)
        if c is None:return
        q=c["samples"]
        if not q or now-q[-1][0]>=10:q.append((now,bool(fresh)))
        self.trim(q,now)

    def summary(self,key,now,warning_minutes):
        c=self.channels.get(key)
        empty={"window_hours":24,"observed_reports":0,"invalid_reports":0,"interval_count":0,
               "median_minutes":None,"average_minutes":None,"max_minutes":None,
               "p95_minutes":None,"p99_minutes":None,"late_intervals":0,
               "fresh_pct":None,"sample_count":0,"first_sample":None,"last_sample":None}
        if not c:return empty
        for k in ("events","intervals","samples"):self.trim(c[k],now)
        intervals=sorted(x[1]/60 for x in c["intervals"])
        samples=c["samples"];events=c["events"];n=len(intervals)
        def quantile(p):return intervals[max(0,ceil(n*p)-1)] if n else None
        return {**empty,"observed_reports":sum(v for _,v in events),"invalid_reports":sum(not v for _,v in events),
                "interval_count":n,"median_minutes":median(intervals) if n else None,
                "average_minutes":sum(intervals)/n if n else None,
                "max_minutes":intervals[-1] if n else None,"p95_minutes":quantile(.95),"p99_minutes":quantile(.99),
                "late_intervals":sum(x>warning_minutes for x in intervals),
                "fresh_pct":100*sum(v for _,v in samples)/len(samples) if samples else None,
                "sample_count":len(samples),"first_sample":samples[0][0] if samples else None,
                "last_sample":samples[-1][0] if samples else None}
