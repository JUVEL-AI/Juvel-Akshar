"""One page that answers "why is nothing calling?": every switch, hold and count the dialer looks at, in plain words."""
from __future__ import annotations
import json
from datetime import datetime, timedelta

from . import ops
from .models import Status
from .rules import in_hours, next_open
from .store import iso, parse


def _local(dt, tz) -> str:
    return dt.astimezone(tz).strftime("%a %d %b, %H:%M") if dt else ""


def check(engine, now: datetime) -> dict:
    ops.apply_overrides(engine)                       # what the next tick would really use
    cfg, st, tz, c = engine.cfg, engine.store, engine.cfg.tz, engine.c
    master = engine.control_state()
    hours_ok = in_hours(now, c, tz)
    opens = None if hours_ok else next_open(now, c, tz)
    v = (cfg.dialer.get("vapi") or {})
    live = cfg.dialer.get("type") == "vapi" and bool(v.get("api_key"))
    ids = v.get("phone_number_ids") or {}
    holds = engine._campus_holds(now)
    only_all = (st.kv_get("only_priority") or "") == "1"
    waiting_s = (Status.QUEUED.value, Status.RETRY.value)

    try:
        tick = json.loads(st.kv_get("last_tick") or "null")
    except Exception:
        tick = None
    tick_age = None
    if tick and tick.get("at"):
        a = parse(tick["at"])
        tick_age = int((now - a).total_seconds()) if a else None

    problems: list[str] = []
    if tick_age is None:
        problems.append("The minute timer has not reported yet (or this is the first run after an update).")
    elif tick_age > 180:
        problems.append(f"The minute timer last ran {tick_age // 60} minutes ago. Nothing can call until it runs again (Supabase cron or the backend is down).")
    if tick and tick.get("error"):
        problems.append("The last timer run reported an error: " + str(tick["error"])[:160])
    if not live:
        problems.append("Live calling is not set up: the Vapi key or the dialer type is missing on the Connections page.")
    if master != "running":
        problems.append(f"The master switch is {engine.CONTROL_LABEL.get(master, master)}. No campus can call.")

    camps = []
    for k, cc in cfg.campuses.items():
        why: list[str] = []
        state = engine.campus_state(k)
        duty = engine._on_duty(k)
        n = {r["status"]: r["n"] for r in st.q("SELECT status, COUNT(*) n FROM leads WHERE source<>'test' AND campus=? AND status IN (?,?) GROUP BY status", (k, *waiting_s))}
        due = st.one("SELECT COUNT(*) n, MIN(next_attempt_at) first FROM leads WHERE source<>'test' AND campus=? AND status IN (?,?) AND next_attempt_at<=?", (k, *waiting_s, iso(now)))
        nxt = st.one("SELECT MIN(next_attempt_at) t FROM leads WHERE source<>'test' AND campus=? AND status IN (?,?) AND next_attempt_at>?", (k, *waiting_s, iso(now)))
        pri = st.one("SELECT COUNT(*) n FROM leads WHERE source<>'test' AND campus=? AND status IN (?,?) AND COALESCE(priority,0)=1", (k, *waiting_s))["n"]
        due_pri = st.one("SELECT COUNT(*) n FROM leads WHERE source<>'test' AND campus=? AND status IN (?,?) AND COALESCE(priority,0)=1 AND next_attempt_at<=?", (k, *waiting_s, iso(now)))["n"]
        only = only_all or (st.kv_get("only_priority_" + k) or "") == "1"
        inflight = st.one("SELECT COUNT(*) n FROM leads WHERE source<>'test' AND campus=? AND status=? AND updated_at>?", (k, Status.CALLING.value, iso(now - timedelta(minutes=3))))["n"]
        hold = holds.get(k)
        total = sum(n.values())
        if master != "running":
            why.append("The master switch is not running.")
        if state != "running":
            who = st.kv_get(f"control_{k}_by") or ""
            why.append(f"This campus is {engine.CONTROL_LABEL.get(state, state)}" + (f" (set by {who})" if who else "") + ". Press Start on the dashboard.")
        if not duty:
            why.append("No counselor is marked on duty. Tick one on the Settings page.")
        if not hours_ok:
            why.append(f"Outside calling hours. Calling opens {_local(opens, tz)}.")
        if live and not (ids.get(k) or v.get("phone_number_id")):
            why.append("No Vapi phone number ID is saved for this campus (Connections page).")
        if total == 0:
            why.append("Nobody is waiting: the queue is empty.")
        elif (due["n"] or 0) == 0:
            why.append("Everybody waiting is scheduled for later" + (f" (the next is at {_local(parse(nxt['t']), tz)})." if nxt and nxt["t"] else "."))
        elif only and due_pri == 0:
            why.append("\"Marked parents only\" is on for this campus and no marked parent is due.")
        if inflight:
            why.append("A call is on the line right now. The next one starts when it ends.")
        if hold and now < hold:
            why.append(f"The counselor is resting or the line is in its short gap. The next call can go at {_local(hold, tz)}.")
        last = st.one("SELECT c.started_at, c.outcome, c.ended_reason, c.detail, l.name FROM calls c JOIN leads l ON l.id=c.lead_id WHERE l.source<>'test' AND l.campus=? ORDER BY c.started_at DESC LIMIT 1", (k,))
        camps.append({
            "key": k, "label": cc.get("label", k), "state": state, "counselor_on_duty": (duty or {}).get("name", ""),
            "counselors": [{"name": x.get("name", ""), "on_duty": bool(x.get("on_duty", True))} for x in cc.get("counselors", [])],
            "queued": n.get(Status.QUEUED.value, 0), "retry": n.get(Status.RETRY.value, 0), "due_now": due["n"] or 0,
            "marked": pri, "marked_only": only, "next_due": _local(parse(nxt["t"]), tz) if nxt and nxt["t"] else "",
            "on_the_line": inflight, "resting_until": _local(hold, tz) if hold and now < hold else "",
            "vapi_number_id_saved": bool(ids.get(k) or v.get("phone_number_id")),
            "last_call": ({"at": _local(parse(last["started_at"]), tz), "outcome": last["outcome"], "reason": last["ended_reason"] or "",
                           "detail": (last["detail"] or "")[:160], "parent": (last["name"] or "")[:30]} if last else None),
            "can_call_now": not why, "why": why or ["Everything is in order. The next call goes out within a minute."],
        })

    fails = [{"at": _local(parse(r["started_at"]), tz), "campus": r["campus"], "outcome": r["outcome"], "reason": r["ended_reason"] or "",
              "detail": (r["detail"] or "")[:200]}
             for r in st.q("SELECT c.started_at, c.outcome, c.ended_reason, c.detail, l.campus FROM calls c JOIN leads l ON l.id=c.lead_id "
                           "WHERE l.source<>'test' AND c.outcome IN ('FAILED','TRANSFER_FAILED') ORDER BY c.started_at DESC LIMIT 8")]
    sheets = []
    for s in (ops_sheets(engine)):
        sheets.append(s)
    audit = [{"at": _local(parse(r["created_at"]), tz), "who": r["who"], "action": r["action"], "detail": (r["detail"] or "")[:120]}
             for r in st.q("SELECT created_at, who, action, detail FROM audit ORDER BY id DESC LIMIT 10")]
    return {"now": _local(now, tz), "in_hours": hours_ok, "opens": _local(opens, tz) if opens else "", "master": master,
            "master_by": st.kv_get("control_by") or "", "master_at": st.kv_get("control_changed_at") or "", "live": live,
            "timer": {"last_run": _local(parse(tick["at"]), tz) if tick and tick.get("at") else "", "seconds_ago": tick_age,
                      "placed": (tick or {}).get("placed"), "error": (tick or {}).get("error", "")},
            "problems": problems, "campuses": camps, "recent_failures": fails, "sheets": sheets, "audit": audit}


def ops_sheets(engine) -> list[dict]:
    from . import sheets_admin
    out = []
    try:
        for s in sheets_admin.load(engine)["sheets"]:
            try:
                stt = json.loads(engine.store.kv_get("sheet_status_" + s.get("id", "")) or "null") or {}
            except Exception:
                stt = {}
            out.append({"label": s.get("label", ""), "tab": s.get("worksheet", ""), "reading": bool(s.get("enabled", True)),
                        "last_read": stt.get("at", ""), "rows": stt.get("rows"), "new": stt.get("new"), "error": stt.get("error", "")})
    except Exception:
        pass
    return out
