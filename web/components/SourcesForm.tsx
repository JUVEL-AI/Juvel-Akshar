"use client";
import { useState } from "react";
import type { SourcesData, SheetCfg } from "@/lib/backend";

type Preview = { title: string; tabs: string[]; worksheet: string; headers: string[]; row_count: number; sample: Record<string, string>[]; suggested: Record<string, string> };
type Row = SheetCfg & { priority_words_txt?: string; skip_columns_txt?: string; skip_words_txt?: string; spreadsheet: string; preview?: Preview; busy?: boolean; err?: string };

const blank = (n: number): Row => ({ id: "", label: `Sheet ${n}`, spreadsheet_id: "", spreadsheet: "", worksheet: "", enabled: true, columns: {}, start_from: "", backfill_from: "", backfill_to: "" });

export default function SourcesForm({ initial }: { initial: SourcesData | null }) {
  const [d, setD] = useState<SourcesData | null>(initial);
  const [rows, setRows] = useState<Row[]>(() => (initial?.sheets ?? []).map((s) => ({ ...s, spreadsheet: s.spreadsheet_id, skip_columns_txt: (s.skip_columns ?? []).join(", "), skip_words_txt: (s.skip_words ?? []).join(", "), priority_words_txt: (s.priority_words ?? []).join(", ") })));
  const [dc, setDc] = useState(initial?.default_campus ?? "");
  const [order, setOrder] = useState(initial?.date_order ?? "mdy");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!d) return <div className="card"><span className="chip warn">Preview mode: connect the backend to choose sheets</span></div>;

  const upd = (i: number, p: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const check = async (i: number) => {
    const r = rows[i]; upd(i, { busy: true, err: "" });
    const res = await fetch("/api/sources/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spreadsheet: r.spreadsheet, worksheet: r.worksheet }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { upd(i, { busy: false, err: j.error || "Could not read the sheet" }); return; }
    const p: Preview = j.preview;
    const cols = Object.keys(r.columns).length ? r.columns : p.suggested;
    upd(i, { busy: false, preview: p, worksheet: p.worksheet, columns: cols, spreadsheet_id: j.preview.spreadsheet_id });
  };
  const save = async () => {
    setBusy(true); setMsg(null);
    const res = await fetch("/api/sources", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      sheets: rows.map((r) => ({ id: r.id, label: r.label, spreadsheet: r.spreadsheet, worksheet: r.worksheet, columns: r.columns, enabled: r.enabled, start_from: r.start_from ?? "", backfill_from: r.backfill_from ?? "", backfill_to: r.backfill_to ?? "", skip_columns: r.skip_columns_txt ?? "", skip_words: r.skip_words_txt ?? "", year_column: r.year_column ?? "", allowed_year: r.allowed_year ?? "", priority_column: r.priority_column ?? "", priority_words: r.priority_words_txt ?? "" })), default_campus: dc, date_order: order }) });
    const j = await res.json().catch(() => ({}));
    if (res.ok) { setD(j.view); setMsg({ ok: true, text: "Saved. A sheet added now is read once to note who is already in it. Only enquiries that arrive after that are called." }); }
    else setMsg({ ok: false, text: j.error || "Could not save" });
    setBusy(false);
  };

  return (
    <>
      <section className="card set">
        <h2>Google access</h2>
        {d.has_credentials
          ? <p className="sub">Share each lead sheet with this address, as a <b>Viewer</b>: <span className="mono">{d.service_email || "(key saved)"}</span></p>
          : <p className="sub">No Google key yet. Add the <b>Google service account key</b> on the <a href="/integrations" style={{ color: "var(--blue)" }}>Connections</a> page first.</p>}
        {d.from_server && <p className="sub">Now reading the sheet from the server settings. Saving a sheet below replaces it.</p>}
      </section>

      {rows.map((r, i) => (
        <section className="card set" key={i}>
          <p className="sub" style={{ margin: "0 0 6px" }}>{r.status
            ? (r.status.error ? `Last read ${r.status.at}: PROBLEM – ${r.status.error}` : `Last read ${r.status.at}: ${r.status.rows ?? 0} rows in the sheet, ${r.status.readable ?? 0} readable`)
            : "Not read yet (saved sheets are read about once a minute)"}</p>
          <div className="set-row">
            <label className="set-col" style={{ flex: 1 }}>Name
              <input value={r.label} onChange={(e) => upd(i, { label: e.target.value })} /></label>
            <label className="set-col"><span>Call enquiries from date</span>
              <input type="date" value={r.start_from ?? ""} onChange={(e) => upd(i, { start_from: e.target.value })} /></label>
            <label className="set-col"><span>Also call older enquiries, from</span>
              <input type="date" value={r.backfill_from ?? ""} onChange={(e) => upd(i, { backfill_from: e.target.value })} /></label>
            <label className="set-col"><span>to</span>
              <input type="date" value={r.backfill_to ?? ""} onChange={(e) => upd(i, { backfill_to: e.target.value })} /></label>
            <label className="set-col"><span>Reading</span>
              <span><input type="checkbox" checked={r.enabled} onChange={(e) => upd(i, { enabled: e.target.checked })} /> On</span></label>
            <button className="cbtn" onClick={() => setRows(rows.filter((_, k) => k !== i))}>Remove</button>
          </div>
          <div className="set-row">
            <label className="set-col" style={{ flex: 1 }}>Do not call if these columns say…
              <input value={r.skip_columns_txt ?? ""} placeholder="Lead Quality, Remarks on Parents, Status" onChange={(e) => upd(i, { skip_columns_txt: e.target.value })} /></label>
            <label className="set-col" style={{ flex: 1 }}>…any of these words
              <input value={r.skip_words_txt ?? ""} placeholder="not qualified, not interested, admitted (blank = standard list)" onChange={(e) => upd(i, { skip_words_txt: e.target.value })} /></label>
          </div>
          <div className="set-row">
            <label className="set-col" style={{ flex: 1 }}>Academic-year column
              <input value={r.year_column ?? ""} placeholder="Applying-for-Academic-Year" onChange={(e) => upd(i, { year_column: e.target.value })} /></label>
            <label className="set-col" style={{ flex: 1 }}>Call only this year or later
              <input value={r.allowed_year ?? ""} placeholder="2027-2028" onChange={(e) => upd(i, { allowed_year: e.target.value })} /></label>
          </div>
          <p className="sub" style={{ margin: "0 0 6px" }}>Parents applying for an earlier year are closed and not called. A blank year is still called. Leave empty if the sheet has no year column.</p>
          <div className="set-row">
            <label className="set-col" style={{ flex: 1 }}>Priority column (called first)
              <input value={r.priority_column ?? ""} placeholder="Remark" onChange={(e) => upd(i, { priority_column: e.target.value })} /></label>
            <label className="set-col" style={{ flex: 1 }}>…only when it says (optional)
              <input value={r.priority_words_txt ?? ""} placeholder="poh  (blank = any remark)" onChange={(e) => upd(i, { priority_words_txt: e.target.value })} /></label>
          </div>
          <p className="sub" style={{ margin: "0 0 6px" }}>A parent with anything written in this column is called before every other parent, then the rest follow in the usual order. A remark that says “not interested”, “admitted”, “wrong number”, “do not call” and so on is closed, never called. Leave empty to turn this off.</p>
          <p className="sub" style={{ margin: "0 0 6px" }}>Leave the columns empty to turn this off. When a remark in the sheet matches, that parent is closed as “already worked on by the school” and is not called, even if the remark is added later.</p>
          <div className="set-row">
            <label className="set-col" style={{ flex: 2 }}>Google Sheet link
              <input value={r.spreadsheet} placeholder="https://docs.google.com/spreadsheets/d/…" onChange={(e) => upd(i, { spreadsheet: e.target.value })} /></label>
            <label className="set-col" style={{ flex: 1 }}>Tab name
              {r.preview ? <select value={r.worksheet} onChange={(e) => upd(i, { worksheet: e.target.value })} style={{ minHeight: 44, borderRadius: 10, background: "var(--bg)", color: "var(--text)", border: "1px solid var(--line)" }}>
                {r.preview.tabs.map((t) => <option key={t}>{t}</option>)}</select>
                : <input value={r.worksheet} placeholder="Sheet1" onChange={(e) => upd(i, { worksheet: e.target.value })} />}</label>
            <button className="cbtn go" disabled={r.busy || !r.spreadsheet} onClick={() => check(i)}>{r.busy ? "Reading…" : "Check sheet"}</button>
          </div>
          {r.err && <div className="chip bad" role="alert">{r.err}</div>}
          {r.preview && <p className="sub">Found “{r.preview.title}”: {r.preview.row_count} enquiries so far. Pick which column holds each detail the call needs.</p>}
          {(r.preview || Object.keys(r.columns).length > 0) && (
            <div>
              {d.fields.map((f) => {
                const heads = r.preview?.headers ?? Object.values(r.columns);
                return (
                  <div className="int-row" key={f.key}>
                    <label><b>{f.label}</b>{f.required ? " *" : ""}</label>
                    <select value={r.columns[f.key] ?? ""} onChange={(e) => upd(i, { columns: { ...r.columns, [f.key]: e.target.value } })}
                      style={{ minHeight: 44, borderRadius: 10, background: "var(--bg)", color: "var(--text)", border: "1px solid var(--line)", padding: "0 10px" }}>
                      <option value="">{f.required ? "Choose a column…" : "Not used"}</option>
                      {Array.from(new Set([...(r.columns[f.key] ? [r.columns[f.key]] : []), ...heads])).map((h) => <option key={h} value={h}>{h}</option>)}
                    </select>
                  </div>);
              })}
              {r.preview && r.preview.sample.length > 0 && <details style={{ marginTop: 10 }}><summary style={{ cursor: "pointer" }}>First rows of the sheet</summary>
                <pre className="mono sub" style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>{JSON.stringify(r.preview.sample, null, 1)}</pre></details>}
            </div>)}
        </section>
      ))}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button className="cbtn" onClick={() => setRows([...rows, blank(rows.length + 1)])}>+ Add another sheet</button>
        {(d.presets?.length ?? 0) > 0 && <button className="cbtn" onClick={() => setRows((d.presets ?? []).map((p) => ({ ...p, id: "", spreadsheet: p.spreadsheet_id, skip_columns_txt: (p.skip_columns ?? []).join(", "), skip_words_txt: (p.skip_words ?? []).join(", ") })))}>Load Akshar Arbol sheets</button>}
      </div>
      <p className="sub"><b>Call enquiries from date:</b> leave empty and only enquiries that arrive <i>after you save</i> are called. Pick a date and every enquiry on or after it is called (3 a minute, in calling hours); older ones stay silent. Move the date earlier later and the extra ones are called too.</p>
      {(d.presets?.length ?? 0) > 0 && <p className="sub">“Load Akshar Arbol sheets” fills in the school's Meta, Google Ads and website sheets with the right columns. Press Save sheets after sharing them with the address above.</p>}

      <section className="card set">
        <h2>Rules for all sheets</h2>
        <div className="set-row">
          <label className="set-col" style={{ flex: 1 }}>If a parent answers “either” or leaves the campus blank, call
            <select value={dc} onChange={(e) => setDc(e.target.value)} style={{ minHeight: 44, borderRadius: 10, background: "var(--bg)", color: "var(--text)", border: "1px solid var(--line)", padding: "0 10px" }}>
              <option value="">Nobody: a person checks it</option>
              {Object.entries(d.campuses).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select></label>
          <label className="set-col" style={{ flex: 1 }}>Dates like 03/04/2026 mean
            <select value={order} onChange={(e) => setOrder(e.target.value)} style={{ minHeight: 44, borderRadius: 10, background: "var(--bg)", color: "var(--text)", border: "1px solid var(--line)", padding: "0 10px" }}>
              <option value="mdy">Month first (March 4)</option><option value="dmy">Day first (3 April)</option>
            </select></label>
        </div>
      </section>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button className="cbtn go" disabled={busy} onClick={save}>Save sheets</button>
      </div>
      {msg && <div className={`chip ${msg.ok ? "" : "bad"}`} role="status">{msg.text}</div>}
    </>
  );
}
