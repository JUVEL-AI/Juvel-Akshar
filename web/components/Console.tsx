"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import LogoutButton from "./LogoutButton";
import type { ConsoleData, Lead } from "@/lib/types";

const META: Record<string, { label: string; tone: string; bg: string; group: string }> = {
  TRANSFERRED: { label: "Transferred", tone: "#3DDC97", bg: "rgba(61,220,151,.14)", group: "transferred" },
  ANSWERED_NOT_TRANSFERRED: { label: "Call back needed", tone: "#FF8A8A", bg: "rgba(255,107,107,.15)", group: "callback" },
  RETRY: { label: "Retrying", tone: "#FFB547", bg: "rgba(255,181,71,.14)", group: "retry" },
  CALLING: { label: "Calling now", tone: "#3DDC97", bg: "rgba(61,220,151,.14)", group: "retry" },
  QUEUED: { label: "Waiting to call", tone: "#8FA1B5", bg: "rgba(143,161,181,.12)", group: "retry" },
  NO_RESPONSE: { label: "No response", tone: "#C4D0DD", bg: "rgba(143,161,181,.16)", group: "callback" },
  NEEDS_REVIEW: { label: "Needs review", tone: "#6AA7FF", bg: "rgba(106,167,255,.15)", group: "review" },
  INVALID_PHONE: { label: "Bad phone number", tone: "#6AA7FF", bg: "rgba(106,167,255,.15)", group: "review" },
  STALE: { label: "Too old to call", tone: "#6AA7FF", bg: "rgba(106,167,255,.15)", group: "review" },
  DUPLICATE: { label: "Duplicate", tone: "#8FA1B5", bg: "rgba(143,161,181,.12)", group: "other" },
  RESOLVED: { label: "Done", tone: "#3DDC97", bg: "rgba(61,220,151,.10)", group: "other" },
  DO_NOT_CALL: { label: "Do not call", tone: "#8FA1B5", bg: "rgba(143,161,181,.12)", group: "other" },
};
const fmtPhone = (p: string) => (/^\+91\d{10}$/.test(p) ? `+91 ${p.slice(3, 8)} ${p.slice(8)}` : p);
const meta = (s: string) => META[s] ?? { label: s, tone: "#8FA1B5", bg: "rgba(143,161,181,.12)", group: "other" };
const FILTERS: [string, string][] = [["all", "All"], ["transferred", "Transferred"], ["retry", "Retrying"], ["callback", "Call back"], ["review", "Review"]];
const mmss = (s: number | null) => (s === null ? "—" : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`);

const STAGES = [
  { label: "Greeting the parent", says: "PARENT HEARS", text: "Hello, calling from Akshar Arbol International School regarding your registration. Your counselor from the admissions team will speak with you now. Please stay on the line. Connecting you to the counselor of your campus." },
  { label: "Ringing the counselor", says: "COUNSELOR PHONE", text: "Rings for 25 seconds. If nobody answers, the backup number is tried next." },
  { label: "Whisper to counselor", says: "COUNSELOR HEARS", text: "Admissions inquiry. Parent Suresh, student Rohan, class LKG, T Nagar campus. Connecting now." },
  { label: "Connected", says: "LIVE", text: "Parent and counselor are talking. The result is saved automatically." },
];

function whisperFor(l: Lead, campusLabel: string) {
  if (!l.campus) return "No call is made. The campus could not be read, so an alert asks a person to follow up.";
  if (l.student && l.class) return `Admissions inquiry. Parent ${l.parent || "name not given"}, student ${l.student}, class ${l.class.replace(" grade", "")}, ${campusLabel} campus. Connecting now.`;
  if (l.student) return `Admissions inquiry. Parent ${l.parent || "name not given"}, student ${l.student}, ${campusLabel} campus. Connecting now.`;
  return `Admissions inquiry. Parent ${l.parent || "name not given"}, ${campusLabel} campus. Connecting now.`;
}

function timeline(l: Lead, campusLabel: string) {
  const t: { title: string; sub: string; color: string }[] = [{ title: "Form submitted", sub: `${l.time} · enquiry received`, color: "#6AA7FF" }];
  if (l.first_call_seconds !== null) t.push({ title: "Parent called", sub: `After ${mmss(l.first_call_seconds)} from the ${campusLabel} number`, color: "#3DDC97" });
  switch (l.status) {
    case "TRANSFERRED": t.push({ title: "Whisper played to the counselor", sub: "Student and class announced", color: "#3DDC97" }, { title: "Connected", sub: "Result saved", color: "#3DDC97" }); break;
    case "ANSWERED_NOT_TRANSFERRED": t.push({ title: "Parent answered, no counselor was free", sub: "Nobody could take the call, so the parent was not transferred", color: "#FFB547" }, { title: "Fallback message played", sub: "Parent was told a counselor will call back", color: "#FFB547" }, { title: "Email sent: call back needed", sub: "Parent details included", color: "#FF8A8A" }); break;
    case "RETRY": t.push({ title: "No answer", sub: `Attempt ${l.attempts} of 4. Next try inside calling hours`, color: "#FFB547" }); break;
    case "NO_RESPONSE": t.push({ title: "All 4 attempts used", sub: "Parent never answered", color: "#8FA1B5" }, { title: "Email sent: please try by hand", sub: "Parent details included", color: "#FF8A8A" }); break;
    default: if (l.note) t.push({ title: meta(l.status).label, sub: l.note, color: "#6AA7FF" });
  }
  return t;
}

export default function Console({ data, demo, error, pinRequired = false, role = "admin", user = "", day }: { data: ConsoleData; demo: boolean; error?: string; pinRequired?: boolean; role?: "super" | "admin" | "staff"; user?: string; day?: string }) {
  const admin = role !== "staff";
  const canDownload = !demo && (admin || (data.staff_download !== false && Object.keys(data.campuses).length === 1));   // staff limited to one campus get their own campus's files
  const superAdmin = role === "super";
  const router = useRouter();
  const [campus, setCampus] = useState("all");
  const [filter, setFilter] = useState("all");
  const [pageSize, setPageSize] = useState<"10" | "50" | "100" | "all">("50");
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [stage, setStage] = useState(0);
  const [ask, setAsk] = useState<"start" | "pause" | "stop" | null>(null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [ctlErr, setCtlErr] = useState("");
  const [askCampus, setAskCampus] = useState("");                    // "" = the master switch for the whole school
  const ctl = data.control?.state ?? "running";
  const isAdm = role === "admin" || role === "super";
  const askLabel = askCampus ? (data.campuses[askCampus] ?? askCampus) : "";
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ id: number; when: string; parent: string; student: string; class: string; campus: string; phone: string; status: string; attempts: number; note: string }[] | null>(null);
  useEffect(() => {
    if (q.trim().length < 3 || demo) { setFound(null); return; }
    const t = setTimeout(async () => { const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`); setFound(r.ok ? await r.json() : []); }, 350);
    return () => clearTimeout(t);
  }, [q, demo]);
  const toggleDuty = async (k: string, idx: number) => {
    const cs = data.campus_status?.[k]; if (!cs || demo) return;
    const counselors = cs.counselors.map((c, i) => (i === idx ? { ...c, on_duty: !c.on_duty } : c));
    await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ campuses: { [k]: { counselors } } }) });
    router.refresh();
  };

  useEffect(() => { const t = setInterval(() => setStage((s) => (s + 1) % 4), 2600); return () => clearInterval(t); }, []);
  const [fastLive, setFastLive] = useState<{ at: string; live: NonNullable<ConsoleData["live"]> } | null>(null);
  const useFast = fastLive && fastLive.at === data.generated_at ? fastLive.live : null;                 // the small feed, until the full page catches up
  const liveNow = (useFast ?? data.live ?? []).filter((l) => campus === "all" || l.campus === campus);
  useEffect(() => { if (demo) return; const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 30000); return () => clearInterval(t); }, [demo, router]);
  useEffect(() => {                                            // the calling card asks for itself every 3 seconds, so it matches the phone
    if (demo) return;
    let stop = false;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/live", { cache: "no-store" });
        if (!r.ok) return;
        const j = await r.json();
        if (!stop && Array.isArray(j.live)) setFastLive({ at: data.generated_at, live: j.live });
      } catch { /* the next try will do */ }
    };
    tick();
    const t = setInterval(tick, 3000);
    return () => { stop = true; clearInterval(t); };
  }, [demo, data.generated_at]);

  const label = (k: string) => data.campuses[k] ?? (k ? k : "Campus unknown");
  const inCampus = useMemo(() => data.leads.filter((l) => campus === "all" || l.campus === campus), [data, campus]);
  const canNote = (l: Lead) => !!l.can_note || l.status === "TRANSFERRED" || l.status === "ANSWERED_NOT_TRANSFERRED" || (l.calls ?? []).some((c) => c.outcome === "TRANSFERRED" || c.outcome === "TRANSFER_FAILED");   // also after a counselor's call back and Mark done
  const reached = (l: Lead) => l.status === "TRANSFERRED" || (l.calls ?? []).some((c) => c.outcome === "TRANSFERRED");   // still counted after the counselor saves an outcome
  const rows = inCampus.filter((l) => filter === "all" || (filter === "transferred" ? reached(l) : meta(l.status).group === filter));
  const per = pageSize === "all" ? Math.max(rows.length, 1) : Number(pageSize);
  const pages = Math.max(1, Math.ceil(rows.length / per));
  const pg = Math.min(page, pages - 1);
  const shown = rows.slice(pg * per, pg * per + per);
  const sel = data.leads.find((l) => l.id === picked) ?? rows[0] ?? data.leads[0];

  const called = inCampus.filter((l) => l.first_call_seconds !== null);
  const fast = called.filter((l) => (l.first_call_seconds ?? 0) <= 300).length;
  const pct = called.length ? Math.round((fast * 100) / called.length) : 0;
  const secs = called.map((l) => l.first_call_seconds as number).sort((a, b) => a - b);
  const med = secs.length ? secs[Math.floor(secs.length / 2)] : 0;
  const tr = inCampus.filter(reached).length;
  const cb = inCampus.filter((l) => l.status === "ANSWERED_NOT_TRANSFERRED").length;
  const share = inCampus.length ? Math.round((tr * 100) / inCampus.length) : 0;
  const kpis = [
    { l: "Enquiries today", v: String(inCampus.length), n: "from the registration form", c: "#E8EEF5", f: 100 },
    { l: "Called within 5 minutes", v: `${pct}%`, n: `median first call ${mmss(med)}`, c: "#3DDC97", f: pct },
    { l: "Connected to a counselor", v: String(tr), n: `${share}% of enquiries`, c: "#6AA7FF", f: share },
    { l: "Call-backs needed", v: String(cb), n: cb ? "counselor must ring these parents" : "all clear", c: cb ? "#FF8A8A" : "#3DDC97", f: cb ? 100 : 8 },
  ];
  const attn = inCampus.filter((l) => ["ANSWERED_NOT_TRANSFERRED", "NEEDS_REVIEW", "NO_RESPONSE", "INVALID_PHONE", "STALE"].includes(l.status));
  const outcomeKeys = ["TRANSFERRED", "RETRY", "ANSWERED_NOT_TRANSFERRED", "NO_RESPONSE", "NEEDS_REVIEW"];
  const total = Math.max(inCampus.length, 1);
  const byHour: Record<number, number> = {};
  inCampus.forEach((l) => { const h = parseInt(l.time.slice(0, 2), 10); byHour[h] = (byHour[h] ?? 0) + 1; });
  const hours = Array.from({ length: 10 }, (_, i) => 9 + i);
  const maxH = Math.max(1, ...hours.map((h) => byHour[h] ?? 0));
  const markDone = async (id: number) => {
    if (demo) return;
    await fetch(`/api/resolve/${id}`, { method: "POST" });
    router.refresh();
  };
  const [leadMsg, setLeadMsg] = useState("");
  const OUTCOMES: [string, string][] = [["interested_next", "Interested - next steps"], ["not_interested", "Not interested"], ["needs_time", "Needs time to decide"], ["parent_callback", "Parent will call back"], ["school_cannot_support", "School cannot support"], ["other", "Other (type the reason)"]];
  const OUTCOME_LABEL: Record<string, string> = { ...Object.fromEntries(OUTCOMES), dnd: "Do not disturb", admitted: "Admitted", not_admitted: "Not admitted", interested: "Interested, follow up" };
  const [pick, setPick] = useState<{ id: number; v: string; dnd: boolean; text: string }>({ id: 0, v: "", dnd: false, text: "" });
  const saveOutcome = async (id: number, v: string, dnd: boolean, text: string) => {
    if (demo || (!v && !dnd)) return;
    if (v === "other" && !text.trim()) { setLeadMsg("Type the reason the parent gave"); return; }
    if (dnd && !window.confirm("Mark this parent as Do not disturb? They will never be called again.")) return;
    const r = await fetch(`/api/outcome/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ outcome: v, dnd, text }) });
    const j = await r.json().catch(() => ({}));
    setLeadMsg(r.ok ? "" : j.error || "Could not save");
    if (r.ok) { setPick({ id: 0, v: "", dnd: false, text: "" }); router.refresh(); }
  };
  const leadAction = async (id: number, kind: "call" | "delete") => {
    if (demo) return;
    const ok = kind === "call"
      ? window.confirm("Call this parent now, even if it is outside calling hours? Use this only for your own test numbers or when the school says so.")
      : window.confirm("Delete this enquiry and its call records? The same phone number can then be added again. This cannot be undone.");
    if (!ok) return;
    setLeadMsg("");
    const r = await fetch(`/api/lead/${id}/${kind === "call" ? "call" : "delete"}`, { method: "POST" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setLeadMsg(j.error || "Could not do that"); return; }
    if (kind === "delete") setPicked(null);
    router.refresh();
  };
  const [recallMsg, setRecallMsg] = useState("");
  const [parkMsg, setParkMsg] = useState("");
  const queueParked = async () => {
    if (demo || !window.confirm("Put back every parent who was parked when calling was stopped? They will be called one at a time, newest first, inside calling hours. Parents who were already called or are on the do-not-call list are skipped.")) return;
    setParkMsg("Working…");
    const r = await fetch("/api/queue-parked", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    const j = await r.json().catch(() => ({}));
    setParkMsg(r.ok ? `${j.queued} parents queued. Make sure calling is ON.` : j.error || "Could not do that");
    router.refresh();
  };
  const recallWaiting = data.recall?.waiting ?? 0;
  const recall = async (ids: number[]) => {
    if (demo || !ids.length) return;
    if (!window.confirm(ids.length === 1 ? "Call this parent back now? They hear the greeting and are then connected to the counselor."
      : `Call back ${ids.length} parents, one at a time? Each parent hears the greeting and is connected to the counselor. The next call starts only when the previous one has ended, so keep your phone free.`)) return;
    setRecallMsg("");
    const r = await fetch("/api/recall", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) });
    const j = await r.json().catch(() => ({}));
    setRecallMsg(r.ok ? (j.queued ? `${j.queued} parent${j.queued > 1 ? "s" : ""} added. ${j.waiting} still waiting.` : "Nothing to call back (already queued, not allowed, or the number is blocked).") : (j.error || "Could not start"));
    router.refresh();
  };
  const recallCancel = async () => {
    if (demo || !window.confirm("Stop the call-back list? Calls already started will finish.")) return;
    await fetch("/api/recall", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel" }) });
    setRecallMsg("Call-back list cleared.");
    router.refresh();
  };
  const sendControl = async () => {
    if (!ask) return;
    if (demo) { setAsk(null); return; }
    setBusy(true); setCtlErr("");
    try {
      const r = await fetch("/api/control", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: ask, pin, ...(askCampus ? { campus: askCampus } : {}) }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setCtlErr(j.error || "Could not change the setting. Try again."); setBusy(false); return; }
      setAsk(null); setPin(""); router.refresh();
    } catch { setCtlErr("Could not reach the server."); }
    setBusy(false);
  };
  const live = data.leads.find((l) => l.status === "CALLING");
  const st = STAGES[stage];

  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
          <div className="logo">V</div>
          <div><h1>Juvel Calling</h1><div className="sub">Akshar Arbol International School · Admissions</div></div>
        </div>
        <div className="chips">
          {demo && <span className="chip warn">Sample data for preview</span>}
          {error && <span className="chip bad" title={error}>Backend not reachable ({error.replace(/^Error: /, "").slice(0, 70)})</span>}
          <span className="chip"><span className="dot" />{data.hours_label ?? "Mon–Fri 8:30–2:30 · Sat 9:00–2:00"}</span>
          <Link href="/check" className="chip" style={{ textDecoration: "none", color: "inherit" }}>🩺 Check calling</Link>
          {admin && <Link href="/settings" className="chip" style={{ textDecoration: "none", color: "inherit" }}>⚙ Settings</Link>}
          {admin && <Link href="/sources" className="chip" style={{ textDecoration: "none", color: "inherit" }}>📄 Lead sheets</Link>}
          {superAdmin && <Link href="/test" className="chip" style={{ textDecoration: "none", color: "inherit" }}>🧪 Test lab</Link>}
          {superAdmin && <Link href="/integrations" className="chip" style={{ textDecoration: "none", color: "inherit" }}>🔌 Connections</Link>}
          {user && <span className="chip" title="Signed in as">{user}{role === "super" ? " · super admin" : admin ? " · admin" : ""}</span>}
          {user && <LogoutButton />}
        </div>
      </header>

      {isAdm && (<section className={`ctl ${ctl}`} aria-label="Calling control">
        <div className="ctl-state">
          <span className="ctl-dot" />
          <div>
            <b>{ctl === "running" ? "Calling is ON" : ctl === "paused" ? "Calling is PAUSED" : "Calling is STOPPED"}</b>
            <div className="sub">
              {ctl === "running" && "New enquiries are called within minutes, inside calling hours."}
              {ctl === "paused" && "No calls are going out. Enquiries are still saved and will be called when you press Start."}
              {ctl === "stopped" && "No calls are going out. Waiting enquiries were moved to Needs review for your team to call by hand."}
            </div>
          </div>
        </div>
        <div className="ctl-btns">
          <button type="button" className="cbtn go" disabled={ctl === "running"} onClick={() => { setCtlErr(""); setAskCampus(""); setAsk("start"); }}>▶ Start</button>
          <button type="button" className="cbtn pause" disabled={ctl !== "running"} onClick={() => { setCtlErr(""); setAskCampus(""); setAsk("pause"); }}>⏸ Pause</button>
          <button type="button" className="cbtn stop" disabled={ctl === "stopped"} onClick={() => { setCtlErr(""); setAskCampus(""); setAsk("stop"); }}>⏹ Stop</button>
          {!demo && <button type="button" className="cbtn" onClick={queueParked}>↻ Call parked parents</button>}
        </div>
        {parkMsg && <div className="sub" role="status" style={{ marginTop: 6 }}>{parkMsg}</div>}
      </section>)}

      {Object.entries(data.campuses).map(([k, name]) => {
        const cs = data.control?.campuses?.[k]?.state ?? "running";
        const eff = ctl !== "running" ? ctl : cs;
        const open = (a: "start" | "pause" | "stop") => { setCtlErr(""); setAskCampus(k); setAsk(a); };
        return (
          <section key={k} className={`ctl ${eff}`} aria-label={`Calling control for ${name}`}>
            <div className="ctl-state">
              <span className="ctl-dot" />
              <div>
                <b>{name}: {eff === "running" ? "calling is ON" : eff === "paused" ? "calling is PAUSED" : "calling is STOPPED"}</b>
                <div className="sub">{ctl !== "running" ? `The whole school is ${ctl === "paused" ? "paused" : "stopped"} by an admin.` : cs === "running" ? "New enquiries for this campus are called within minutes, inside calling hours." : cs === "paused" ? "No calls for this campus. Enquiries are saved and called when you press Start." : "No calls for this campus. Waiting enquiries were moved to Needs review."}</div>
              </div>
            </div>
            <div className="ctl-btns">
              <button type="button" className="cbtn go" disabled={cs === "running"} onClick={() => open("start")}>▶ Start</button>
              <button type="button" className="cbtn pause" disabled={cs !== "running"} onClick={() => open("pause")}>⏸ Pause</button>
              <button type="button" className="cbtn stop" disabled={cs === "stopped"} onClick={() => open("stop")}>⏹ Stop</button>
            </div>
          </section>
        );
      })}

      {ask && (
        <div className="modal-bg" role="dialog" aria-modal="true" aria-label="Confirm" onClick={() => !busy && setAsk(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>{ask === "start" ? "Start calling" : ask === "pause" ? "Pause calling" : "Stop calling"}{askLabel ? ` for ${askLabel}` : ""}?</h2>
            <p>
              {ask === "start" && "Calls go out again. Enquiries that arrived while paused are called now (anything older than 48 hours is skipped)."}
              {ask === "pause" && "No new calls will start. Calls already ringing finish normally. Enquiries are still saved and called when you press Start."}
              {ask === "stop" && "No new calls will start" + (askLabel ? " for this campus" : "") + ", and every enquiry waiting to be called is moved to Needs review for your team to call by hand. Calls already ringing finish normally. New enquiries are also parked until you press Start."}
            </p>
            {pinRequired && <label className="pin">PIN<input type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value)} /></label>}
            {ctlErr && <div className="err">{ctlErr}</div>}
            {demo && <div className="sub">Preview mode: nothing will change.</div>}
            <div className="modal-btns">
              <button type="button" className="cbtn" disabled={busy} onClick={() => setAsk(null)}>Cancel</button>
              <button type="button" className={`cbtn ${ask === "start" ? "go" : ask === "pause" ? "pause" : "stop"}`} disabled={busy || (pinRequired && !pin)} onClick={sendControl}>
                {busy ? "Please wait…" : ask === "start" ? "Yes, start" : ask === "pause" ? "Yes, pause" : "Yes, stop"}
              </button>
            </div>
          </div>
        </div>
      )}

      {data.campus_status && (
        <div className="chips" aria-label="Counselors on duty">
          {Object.entries(data.campus_status).map(([k, cs]) => cs.counselors.map((c, i) => (
            <span key={k + i} className={`duty ${c.on_duty ? "" : "off"}`}>
              {cs.label}: {c.name} {c.on_duty ? "on duty" : "OUT"}
              {admin && !demo && <button type="button" onClick={() => toggleDuty(k, i)}>{c.on_duty ? "Mark out" : "Mark in"}</button>}
            </span>)))}
          {Object.values(data.campus_status).some((c) => !c.on_duty) && <span className="chip bad">A campus has nobody on duty. Its enquiries are waiting.</span>}
        </div>
      )}

      <div className="toolbar">
        <input type="date" aria-label="Day" value={day ?? data.day.slice(0, 10)} disabled={demo}
          onChange={(e) => e.target.value && router.push(`/?day=${e.target.value}`)} />
        <input type="search" aria-label="Search parent, student or phone" placeholder="Search parent, student or last digits of a phone…" value={q} onChange={(e) => setQ(e.target.value)} />
        {canDownload && <a className="cbtn" style={{ textDecoration: "none" }} href={`/api/export${day ? `?day=${day}` : ""}`}>⬇ Download Excel (CSV)</a>}
        {canDownload && <a className="cbtn" style={{ textDecoration: "none" }} href={`/api/export?kind=calls${day ? `&day=${day}` : ""}`}>⬇ Download call log (every call)</a>}
      </div>
      {found && (
        <section className="card srch" aria-label="Search results">
          <h2>{found.length} match{found.length === 1 ? "" : "es"} for “{q}”</h2>
          {found.map((f) => (
            <div className="sr" key={f.id}><span className="mono">{f.when}</span><b>{f.parent || "Parent"}</b><span>{f.student}{f.class ? ` · ${f.class}` : ""}</span><span>{f.campus}</span><span className="mono">{f.phone}</span><span className="pill" style={{ color: meta(f.status).tone, background: meta(f.status).bg }}>{meta(f.status).label}</span></div>
          ))}
        </section>
      )}

      <nav className="tabs" aria-label="Campus">
        {[["all", "All campuses"], ...Object.entries(data.campuses)].map(([k, name]) => (
          <button key={k} type="button" className="tab" aria-pressed={campus === k} onClick={() => setCampus(k)}>
            {name}<span className="n">{data.leads.filter((l) => k === "all" || l.campus === k).length}</span>
          </button>
        ))}
      </nav>

      {liveNow.length > 0 && (
        <section className="card" aria-label="Calling card" style={{ borderColor: liveNow.some((l) => l.phase !== "not_connected") ? "#3DDC97" : "#2A3A4B", marginBottom: 14 }}>
          <h2 style={{ color: "#3DDC97", marginBottom: 8 }}>Calling card</h2>
          {liveNow.map((l) => {
            const on = l.phase !== "not_connected";
            const tag = l.phase === "calling" ? { t: "Calling this parent now", c: "#FFB547" } : l.phase === "connected" ? { t: "Connected to you", c: "#3DDC97" } : { t: "Did not connect", c: "#8FA1B5" };
            return (
              <button key={`${l.campus}-${l.id}`} type="button" onClick={() => setPicked(l.id)}
                style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "baseline", padding: on ? "12px 10px" : "4px 0", fontSize: on ? 19 : 14, opacity: on ? 1 : 0.75, width: "100%", textAlign: "left", background: on ? "rgba(61,220,151,.12)" : "none", borderRadius: 8, border: 0, color: "inherit", cursor: "pointer", marginBottom: 6 }}>
                <span className="pill" style={{ color: tag.c, background: "rgba(255,255,255,.06)" }}>{tag.t}</span>
                <b style={on ? { fontSize: 24 } : undefined}>{l.parent || "Parent"}</b>
                {l.phone ? <span className="mono" style={{ fontWeight: 700 }}>{fmtPhone(l.phone)}</span> : l.last4 && <span className="sub">••• {l.last4}</span>}
                {(l.student || l["class"]) && <span>Student: <b>{l.student || "—"}</b>{l["class"] ? ` · ${l["class"]}` : ""}</span>}
                <span>From <b>{l.source || "enquiry"}</b></span>
                {Object.keys(data.campuses).length > 1 && <span className="sub">{data.campuses[l.campus] ?? l.campus}</span>}
                <span className="sub">called {l.since}</span>
              </button>
            );
          })}
          <div className="sub" style={{ marginTop: 6 }}>The card changes only when the next call is placed. After a connected call the next one waits 5 minutes.</div>
        </section>
      )}

      <section className="kpis">
        {kpis.map((k) => (
          <div className="card kpi" key={k.l}>
            <div className="l">{k.l}</div><div className="v" style={{ color: k.c }}>{k.v}</div><div className="sub">{k.n}</div>
            <div className="bar" style={{ width: `${k.f}%`, background: k.c }} />
          </div>
        ))}
      </section>

      <div className="grid">
        <div className="main">
          <section className="card live">
            <div className="row-between">
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}><span className="dot" /><h2>{live ? "Call in progress" : "How every call runs"}</h2></div>
              <span className="mono sub">{live ? `${live.parent} · ${label(live.campus)} campus` : "Preview of the four steps"}</span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 22 }}>
              <div className="wave" aria-hidden="true">{Array.from({ length: 16 }, (_, i) => <span key={i} style={{ animationDelay: `${(i * 0.09).toFixed(2)}s` }} />)}</div>
              <div className="stages">
                {STAGES.map((s, i) => {
                  const done = i < stage, now = i === stage;
                  return (
                    <div className="stage" key={s.label}>
                      <div className="r">
                        <span className="c" style={{ background: done || now ? "#3DDC97" : "#1B2531", borderColor: now ? "rgba(61,220,151,.4)" : "transparent" }}>{i + 1}</span>
                        <span className="ln" style={{ background: done ? "#3DDC97" : "#243040" }} />
                      </div>
                      <div className="t" style={{ color: now ? "#E8EEF5" : done ? "#C4D0DD" : "#8FA1B5" }}>{s.label}</div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="say"><b>{st.says}</b><br />{st.text}</div>
          </section>

          {sel && (
            <section className="card detail">
              <div>
                <div><div className="eyebrow">Selected enquiry</div>
                  <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{sel.parent || "—"}</div>
                  <div className="mono sub" style={{ marginTop: 2 }}>{sel.phone} · {label(sel.campus)}</div>
                  {!demo && (sel.status === "ANSWERED_NOT_TRANSFERRED" || sel.status === "NO_RESPONSE") && (
                    <div style={{ marginTop: 10 }}>
                      <button type="button" className="fchip" onClick={() => recall([sel.id])}>📞 Call back</button>
                    </div>)}
                  {admin && !demo && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                      <button type="button" className="fchip" onClick={() => leadAction(sel.id, "call")}>📞 Call now</button>
                      <button type="button" className="fchip" onClick={() => leadAction(sel.id, "delete")}>🗑 Delete record</button>
                    </div>)}
                  {!demo && (
                    <fieldset style={{ border: "1px solid #2A3A4B", borderRadius: 10, padding: "8px 12px", marginTop: 12 }}>
                      <legend className="eyebrow" style={{ padding: "0 6px" }}>After speaking to the parent</legend>
                      {!canNote(sel) && <div className="sub" style={{ marginBottom: 8 }}>🔒 Locked until this parent has spoken to a counselor (connected by the bot, or called back and marked done), so a result cannot be saved on the wrong enquiry.</div>}
                      <select aria-label="Outcome" disabled={!canNote(sel)} style={{ width: "100%", padding: "8px 10px", fontSize: 15 }}
                        value={pick.id === sel.id ? pick.v : (sel.outcome && OUTCOMES.some(([v]) => v === sel.outcome) ? sel.outcome : "")}
                        onChange={(e) => setPick({ id: sel.id, v: e.target.value, dnd: pick.id === sel.id ? pick.dnd : false, text: pick.id === sel.id ? pick.text : "" })}>
                        <option value="">Choose what the parent said…</option>
                        {OUTCOMES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                      </select>
                      {pick.id === sel.id && pick.v === "other" && (
                        <textarea aria-label="Reason in your words" rows={3} maxLength={200} placeholder="Type what the parent told you (up to 200 characters)"
                          value={pick.text} onChange={(e) => setPick({ ...pick, text: e.target.value })}
                          style={{ width: "100%", marginTop: 8, padding: "8px 10px", fontSize: 15, background: "transparent", color: "inherit", border: "1px solid #2A3A4B", borderRadius: 8, resize: "vertical" }} />)}
                      <label style={{ display: "flex", gap: 8, alignItems: "center", padding: "8px 0 2px", fontSize: 14, cursor: "pointer" }}>
                        <input type="checkbox" disabled={!canNote(sel)} checked={pick.id === sel.id && pick.dnd} onChange={(e) => setPick({ id: sel.id, v: pick.id === sel.id ? pick.v : "", dnd: e.target.checked, text: pick.id === sel.id ? pick.text : "" })} />
                        Parent asked not to be called again (Do not disturb)
                      </label>
                      <button type="button" className="fchip" style={{ marginTop: 6 }} disabled={!canNote(sel) || pick.id !== sel.id || (!pick.v && !pick.dnd) || (pick.v === "other" && !pick.text.trim())}
                        onClick={() => saveOutcome(sel.id, pick.v, pick.dnd, pick.text)}>Save</button>
                      {sel.outcome && <div className="sub" style={{ marginTop: 6 }}>Saved: {sel.outcome === "other" ? (sel.note || "Other") : (OUTCOME_LABEL[sel.outcome] ?? sel.outcome)}. Calling has stopped for this enquiry.</div>}
                    </fieldset>)}
                  {leadMsg && <div className="chip bad" role="alert" style={{ marginTop: 8 }}>{leadMsg}</div>}</div>
                <div>
                  {timeline(sel, label(sel.campus)).map((e, i) => (
                    <div className="tl" key={i}>
                      <div className="rail"><i style={{ background: e.color }} /><s /></div>
                      <div className="body"><div style={{ fontSize: 14, fontWeight: 700 }}>{e.title}</div><div className="sub" style={{ marginTop: 2 }}>{e.sub}</div></div>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="eyebrow">Call records</div>
                {(sel.calls ?? []).length === 0 && <div className="sub" style={{ marginTop: 6 }}>No call has been placed for this enquiry yet.</div>}
                {(sel.calls ?? []).map((k, i) => (
                  <div className="say2" key={i} style={{ marginTop: 10 }}>
                    <b>ATTEMPT {k.attempt} · {k.at}{k.seconds != null ? ` · ${Math.floor(k.seconds / 60)}m ${k.seconds % 60}s` : ""}</b>
                    <p className="sub" style={{ margin: "4px 0" }}>{k.reason ? `Result: ${k.reason.replace(/-/g, " ")}` : k.outcome || "In progress"}</p>
                    {data.records_hidden && <p className="sub" style={{ margin: "4px 0" }}>Recordings and transcripts are available to admins only.</p>}
                    {k.summary && <p style={{ margin: "4px 0" }}>{k.summary}</p>}
                    {k.recording && <audio controls preload="none" src={k.recording} style={{ width: "100%", marginTop: 6 }} />}
                    {k.transcript && <details style={{ marginTop: 6 }}><summary style={{ cursor: "pointer" }}>Transcript</summary><p style={{ whiteSpace: "pre-wrap", marginTop: 6 }}>{k.transcript}</p></details>}
                  </div>))}
              </div>
              <div>
                <div className="eyebrow">What each person hears</div>
                <div className="say2"><b style={{ color: "#6AA7FF" }}>PARENT</b><p>Hello, calling from Akshar Arbol International School regarding your registration. Your counselor from the admissions team will speak with you now. Please stay on the line. Connecting you to your counselor from our {label(sel.campus)} campus.</p></div>
                <div className="say2"><b style={{ color: "#3DDC97" }}>COUNSELOR (BEFORE CONNECTING)</b><p>{whisperFor(sel, label(sel.campus))}</p></div>
                <div className="say2"><b style={{ color: "#FFB547" }}>IF NOBODY PICKS UP</b><p>Thank you for staying on the call. Our admissions counselor will call you back shortly. We look forward to speaking with you soon.</p></div>
              </div>
            </section>
          )}

          <section className="card table">
            <div className="row-between" style={{ padding: "0 18px" }}>
              <h2>Today&apos;s enquiries</h2>
            </div>
            <div className="fchips">
              {FILTERS.map(([k, name]) => <button key={k} type="button" className="fchip" aria-pressed={filter === k} onClick={() => { setFilter(k); setPage(0); }}>{name}</button>)}
            </div>
            {filter === "callback" && !demo && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", padding: "6px 18px 10px" }}>
                <button type="button" className="fchip" disabled={!rows.length} onClick={() => recall(rows.map((l) => l.id))}>📞 Call back all {rows.length}, one by one</button>
                {recallWaiting > 0 && <button type="button" className="fchip" onClick={recallCancel}>■ Stop the list ({recallWaiting} waiting)</button>}
                {recallMsg && <span className="sub" role="status">{recallMsg}</span>}
              </div>)}
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", padding: "6px 18px 10px" }}>
              <label className="sub">Show{" "}
                <select value={pageSize} onChange={(e) => { setPageSize(e.target.value as "10" | "50" | "100" | "all"); setPage(0); }} aria-label="Records per page">
                  <option value="10">10</option><option value="50">50</option><option value="100">100</option><option value="all">All (100+)</option>
                </select>{" "}per page
              </label>
              <span className="sub">{rows.length ? `${pg * per + 1}–${Math.min(rows.length, pg * per + per)} of ${rows.length}` : "0 records"}</span>
              <button type="button" className="fchip" disabled={pg === 0} onClick={() => setPage(pg - 1)}>‹ Previous</button>
              <button type="button" className="fchip" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)}>Next ›</button>
            </div>
            <div className="scroll"><div className="t-in">
              <div className="cols th"><span>Time</span><span>Parent / student</span><span>Campus · class</span><span>First call</span><span>Status</span><span>Attempts</span></div>
              {shown.map((l) => {
                const m = meta(l.status);
                return (
                  <button key={l.id} type="button" className="cols tr" aria-pressed={sel?.id === l.id} onClick={() => setPicked(l.id)}>
                    <span className="mono sub">{l.time}</span>
                    <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}><b>{l.parent || "—"}</b><span className="sub">{l.student ? `Student ${l.student}` : "Student name not given"}</span></span>
                    <span style={{ fontSize: 13.5, color: "#C4D0DD" }}>{label(l.campus)} · {l.class || "Class unclear"}</span>
                    <span className="mono" style={{ fontSize: 13, color: (l.first_call_seconds ?? 9999) <= 300 ? "#3DDC97" : "#8FA1B5" }}>{mmss(l.first_call_seconds)}</span>
                    <span><span className="pill" style={{ color: m.tone, background: m.bg }}>{l.status === "RETRY" ? `Retry ${l.attempts} of 4` : m.label}</span></span>
                    <span className="mono sub">{l.attempts} / 4</span>
                  </button>
                );
              })}
              {rows.length === 0 && <div style={{ padding: "28px 18px", color: "#8FA1B5", fontSize: 14 }}>No enquiries match this filter.</div>}
            </div></div>
          </section>

        </div>

        <aside className="side">
          <section className="card attn">
            <div className="row-between"><h2 style={{ color: "#FF8A8A" }}>Needs your attention</h2>
              <span className="mono" style={{ fontSize: 13, fontWeight: 600, color: "#06231A", background: "#FF8A8A", borderRadius: 999, padding: "3px 10px" }}>{attn.length}</span></div>
            {attn.map((l) => (
              <div className="it" key={l.id}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{l.status === "ANSWERED_NOT_TRANSFERRED" ? `Call back ${l.parent}` : l.status === "NO_RESPONSE" ? `${l.parent} did not answer` : `Check ${l.parent || "this"} enquiry`}</div>
                <div className="sub" style={{ lineHeight: 1.5 }}>{label(l.campus)} · {l.phone} · {l.status === "ANSWERED_NOT_TRANSFERRED" ? "Parent answered, no counselor was free" : l.note || meta(l.status).label}</div>
                {!demo && <button type="button" className="fchip" style={{ marginTop: 8 }} onClick={() => markDone(l.id)}>Mark as done</button>}
              </div>
            ))}
            {attn.length === 0 && <div className="sub" style={{ fontSize: 13.5 }}>Nothing waiting for this campus.</div>}
          </section>

          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h2>Where enquiries ended up</h2>
            {outcomeKeys.map((k) => {
              const n = inCampus.filter((l) => l.status === k).length;
              return (
                <div className="out" key={k}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><b style={{ fontWeight: 600 }}>{meta(k).label}</b><span className="mono sub">{n}</span></div>
                  <div className="trk"><i style={{ width: `${Math.round((n * 100) / total)}%`, background: meta(k).tone }} /></div>
                </div>
              );
            })}
          </section>

          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h2>Enquiries by hour</h2>
            <div className="bars">
              {hours.map((h) => (
                <div key={h}><i style={{ height: `${Math.max(4, Math.round(((byHour[h] ?? 0) / maxH) * 100))}px` }} /><span className="mono sub" style={{ fontSize: 10.5 }}>{h}</span></div>
              ))}
            </div>
          </section>

          <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <h2>Safety net</h2>
            {["Inquiry arrives but no call is placed: you get an email within 10 minutes.", "Counselor busy: the backup number rings automatically.", "Nobody reachable: the parent hears a callback promise and you get the details.", "Calls that get stuck are closed and retried, never left hanging."].map((t) => (
              <div className="safe" key={t}><u>✓</u><span>{t}</span></div>
            ))}
          </section>
        </aside>
      </div>
    </div>
  );
}
