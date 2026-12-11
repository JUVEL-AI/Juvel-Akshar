"use client";
import { useCallback, useEffect, useState } from "react";

type Camp = { key: string; label: string; state: string; counselor_on_duty: string; counselors: { name: string; on_duty: boolean }[];
  queued: number; retry: number; due_now: number; marked: number; marked_only: boolean; next_due: string; on_the_line: number; resting_until: string;
  vapi_number_id_saved: boolean; last_call: { at: string; outcome: string; reason: string; detail: string; parent: string } | null; can_call_now: boolean; why: string[] };
type Report = { now: string; in_hours: boolean; opens: string; master: string; master_by: string; master_at: string; live: boolean;
  timer: { last_run: string; seconds_ago: number | null; placed: number | null; error: string }; problems: string[]; campuses: Camp[];
  recent_failures: { at: string; campus: string; outcome: string; reason: string; detail: string }[];
  sheets: { label: string; tab: string; reading: boolean; last_read: string; rows?: number; new?: number; error: string }[];
  audit: { at: string; who: string; action: string; detail: string }[] };

const ok = { color: "var(--green)" }, bad = { color: "var(--red)" };

export default function CheckPanel() {
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const run = useCallback(async () => {
    setBusy(true); setErr("");
    try {
      const res = await fetch("/api/check", { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) setErr(j.error ?? "Could not run the check"); else setR(j);
    } catch { setErr("Could not reach the dashboard"); }
    setBusy(false);
  }, []);
  useEffect(() => { run(); const t = setInterval(run, 20000); return () => clearInterval(t); }, [run]);

  return (
    <>
      <div className="card" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <button className="cbtn go" onClick={run} disabled={busy}>{busy ? "Checking…" : "Check now"}</button>
        <span className="sub">Refreshes by itself every 20 seconds. {r && <>Time now: <b>{r.now}</b> · {r.in_hours ? "inside calling hours" : `outside calling hours, opens ${r.opens}`}</>}</span>
      </div>
      {err && <div className="card"><span className="chip bad">{err}</span></div>}
      {r && (
        <>
          <div className="card">
            <h3 style={{ margin: "0 0 8px" }}>Whole system</h3>
            <div style={r.problems.length ? bad : ok}>{r.problems.length ? "Something is stopping every campus:" : "No system-wide problem found."}</div>
            <ul style={{ margin: "6px 0 10px", paddingLeft: 20 }}>{r.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
            <div className="sub">Master switch: <b>{r.master}</b>{r.master_by ? ` (set by ${r.master_by})` : ""} · Live calling set up: <b>{r.live ? "yes" : "no"}</b> · Minute timer last ran: <b>{r.timer.last_run || "not yet"}</b>{r.timer.seconds_ago != null ? ` (${r.timer.seconds_ago}s ago, placed ${r.timer.placed ?? 0})` : ""}{r.timer.error ? ` · error: ${r.timer.error}` : ""}</div>
          </div>
          {r.campuses.map((c) => (
            <div className="card" key={c.key}>
              <h3 style={{ margin: "0 0 6px" }}>{c.label} <span style={c.can_call_now ? ok : bad}>{c.can_call_now ? "· ready to call" : "· not calling"}</span></h3>
              <ul style={{ margin: "0 0 10px", paddingLeft: 20 }}>{c.why.map((w, i) => <li key={i} style={c.can_call_now ? ok : undefined}>{w}</li>)}</ul>
              <div className="sub" style={{ lineHeight: 1.7 }}>
                Switch: <b>{c.state}</b> · On duty: <b>{c.counselor_on_duty || "nobody"}</b> ({c.counselors.map((x) => `${x.name} ${x.on_duty ? "on" : "off"}`).join(", ")}) · Vapi number saved: <b>{c.vapi_number_id_saved ? "yes" : "NO"}</b><br />
                Waiting: <b>{c.queued}</b> queued + <b>{c.retry}</b> retry · due now: <b>{c.due_now}</b> · marked (priority): <b>{c.marked}</b>{c.marked_only ? " · marked-only is ON" : ""}{c.next_due ? ` · next scheduled: ${c.next_due}` : ""}<br />
                On the line now: <b>{c.on_the_line}</b>{c.resting_until ? ` · resting until ${c.resting_until}` : ""}<br />
                Last call: {c.last_call ? <b>{c.last_call.at} · {c.last_call.outcome}{c.last_call.reason ? ` · ${c.last_call.reason}` : ""}{c.last_call.detail ? ` · ${c.last_call.detail}` : ""} ({c.last_call.parent})</b> : "none yet"}
              </div>
            </div>
          ))}
          {r.recent_failures.length > 0 && (
            <div className="card"><h3 style={{ margin: "0 0 8px" }}>Latest failed calls</h3>
              <ul style={{ margin: 0, paddingLeft: 20 }}>{r.recent_failures.map((f, i) => <li key={i}>{f.at} · {f.campus} · {f.outcome} · {f.reason || f.detail || "no reason saved"}</li>)}</ul></div>
          )}
          <div className="card"><h3 style={{ margin: "0 0 8px" }}>Lead sheets</h3>
            <ul style={{ margin: 0, paddingLeft: 20 }}>{r.sheets.map((s, i) => <li key={i} style={s.error ? bad : undefined}>{s.label} · {s.tab} · {s.reading ? "reading" : "switched off"}{s.last_read ? ` · last read ${s.last_read}` : ""}{s.error ? ` · ${s.error}` : ""}</li>)}</ul></div>
          <div className="card"><h3 style={{ margin: "0 0 8px" }}>Latest changes (who did what)</h3>
            <ul style={{ margin: 0, paddingLeft: 20 }}>{r.audit.map((a, i) => <li key={i}>{a.at} · {a.who} · {a.action} · {a.detail}</li>)}</ul></div>
        </>
      )}
    </>
  );
}
