/**
 * A small stand-in for the Departmental OKR Report, shown in its frame while
 * a lesson runs. The real report is a fixed file served by the API; this one
 * has the same layout idea (a side menu of departments, one page each) with
 * invented objectives and figures. It keeps the `#page-EXEC .page-header`
 * element the Operation Report page checks to know the report has loaded.
 */
const DEPARTMENTS = [
  {
    key: "HR",
    name: "HR Department",
    progress: 72,
    target: 75,
    okrs: [
      ["Fill client manpower requests within 14 days", 80, 85],
      ["Renew expiring contracts 30 days before end date", 65, 70],
    ],
  },
  {
    key: "OPN",
    name: "Operation Department",
    progress: 58,
    target: 75,
    okrs: [
      ["Submit service confirmations within 5 days of invoice", 52, 75],
      ["Close SRFs within 30 days of job completion", 64, 75],
    ],
  },
  {
    key: "DIGITAL",
    name: "Digitalisation",
    progress: 85,
    target: 75,
    okrs: [
      ["Move timesheets to same day photo upload", 90, 75],
      ["Retire paper PPE checklists", 80, 75],
    ],
  },
] as const;

function status(progress: number, target: number): string {
  if (progress >= target) return '<span class="tag ok">On track</span>';
  if (progress >= target - 10) return '<span class="tag warn">At risk</span>';
  return '<span class="tag bad">Behind</span>';
}

export function tutorialOperationReportHtml(): string {
  const nav = DEPARTMENTS.map(
    (d) => `<div class="nav-item" data-dept="${d.key}" onclick="showDept('${d.key}')">${d.name}</div>`,
  ).join("");
  const summaryRows = DEPARTMENTS.map(
    (d) => `<tr><td>${d.name}</td><td>${d.progress}%</td><td>${d.target}%</td><td>${status(d.progress, d.target)}</td></tr>`,
  ).join("");
  const pages = DEPARTMENTS.map(
    (d) => `<div class="page" id="page-${d.key}">
      <div class="page-header"><h1>${d.name}</h1><p>Objectives and key results, quarter to date</p></div>
      <table><thead><tr><th>Key result</th><th>Progress</th><th>Target</th><th>Status</th></tr></thead><tbody>
      ${d.okrs.map(([kr, p, t]) => `<tr><td>${kr}</td><td>${p}%</td><td>${t}%</td><td>${status(p, t)}</td></tr>`).join("")}
      </tbody></table></div>`,
  ).join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Departmental OKR Report (tutorial sample)</title>
<style>
body{margin:0;font-family:'Segoe UI',Arial,sans-serif;display:flex;min-height:100vh;background:#f6f8f6;color:#101a17}
.sidebar{width:230px;background:#0a4d40;color:#eaf3ef;padding:18px 12px}
.sidebar .t1{font-weight:700;font-size:15px;margin-bottom:2px}.sidebar .t2{font-size:11px;opacity:.75;margin-bottom:16px}
.nav-label{font-size:10px;text-transform:uppercase;letter-spacing:.1em;opacity:.6;margin:14px 6px 6px}
.nav-item{padding:8px 10px;border-radius:8px;font-size:13px;cursor:pointer}.nav-item.active,.nav-item:hover{background:rgba(255,255,255,.12)}
main{flex:1;padding:28px 34px}.page{display:none}.page.active{display:block}
.page-header h1{margin:0;font-size:22px}.page-header p{margin:4px 0 18px;color:#465a54;font-size:13px}
.sample{background:#fdf1de;border:1px solid #d98c1f;color:#7a4b00;border-radius:8px;padding:8px 12px;font-size:12px;margin-bottom:16px}
table{width:100%;border-collapse:collapse;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 1px 2px rgba(0,0,0,.05)}
th,td{text-align:left;padding:10px 14px;font-size:13px;border-bottom:1px solid #e2e8e4}th{background:#e6f2ee;font-size:11px;text-transform:uppercase;letter-spacing:.05em}
.tag{padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600}.ok{background:#e5f6ee;color:#1a9c6b}.warn{background:#fdf1de;color:#d98c1f}.bad{background:#fbe9e5;color:#c8432b}
</style></head><body>
<nav class="sidebar"><div class="t1">Departmental Report</div><div class="t2">OKR Progress Tracker</div>
<div class="nav-label">Overview</div><div class="nav-item active" data-dept="EXEC" onclick="showDept('EXEC')">Executive Summary</div>
<div class="nav-label">Departments</div>${nav}</nav>
<main><div class="sample">Tutorial sample. These figures are invented.</div>
<div class="page active" id="page-EXEC"><div class="page-header"><h1>Executive Summary</h1><p>Overall OKR progress by department against this quarter's target</p></div>
<table><thead><tr><th>Department</th><th>Progress</th><th>Target</th><th>Status</th></tr></thead><tbody>${summaryRows}</tbody></table></div>
${pages}</main>
<script>function showDept(k){document.querySelectorAll('.page').forEach(function(p){p.classList.toggle('active',p.id==='page-'+k)});document.querySelectorAll('.nav-item').forEach(function(n){n.classList.toggle('active',n.getAttribute('data-dept')===k)})}</script>
</body></html>`;
}
