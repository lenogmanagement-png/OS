import { type ReactNode } from "react";
import lenogLogo from "@/assets/lenog-logo.png";
import { Sheet, cell, table, documentFont } from "./print-sheet";
import type { CapaReport } from "@/lib/oebt-api";

/**
 * The Corrective and Preventive Report (CAPA), two sheets, transcribed from
 * the controlled sample.
 *
 * Everything outside the ruled boxes is the form: the masthead, the section
 * headings ("1. Problem Description" … "4. Action Summary"), the SMART labels
 * inside each preventive action, and the closure block. Only the register's
 * fields are substituted in, so a report reprinted after the form is revised
 * is always on the current form.
 *
 * Page 1 carries the particulars, the executive summary and the issue
 * summary; page 2 the action summary, closure and approval — the same split
 * as the source. The sheet zooms its content to fit when a report runs long,
 * which is what keeps a wordy CAPA on two sheets rather than four.
 */

const COMPANY_NO = "202201045674";
const FORM_META = {
  docNo: "Doc No: 001",
  effectiveDate: "Effective Date: 28/04/2025",
  issueNo: "Issue No: 0",
  revNo: "Rev No: 0",
};

/** dd/mm/yyyy, the date style the form is filled in with. */
function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(`${iso}T00:00:00`);
  if (isNaN(d.getTime())) return iso;
  return `${String(d.getDate()).padStart(2, "0")}/${String(
    d.getMonth() + 1,
  ).padStart(2, "0")}/${d.getFullYear()}`;
}

/** Splits a textarea field into its lines, dropping the blank ones. */
const lines = (value: string | null | undefined): string[] =>
  (value ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

// ── Masthead ──────────────────────────────────────────────────────────────

function Masthead({ pageNo, pageCount }: { pageNo: number; pageCount: number }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 12,
        marginBottom: 14,
      }}
    >
      <img src={lenogLogo} alt="Lenog" style={{ width: 78, height: "auto" }} />
      <div style={{ flex: 1, textAlign: "center" }}>
        <div style={{ fontWeight: 700, fontSize: "13pt" }}>LENOG SDN BHD</div>
        <div style={{ fontWeight: 700, fontSize: "8.5pt" }}>
          (Company No.: {COMPANY_NO})
        </div>
        <div style={{ fontWeight: 700, fontSize: "11pt", marginTop: 8 }}>
          CORRECTIVE AND PREVENTIVE REPORT
        </div>
        <div style={{ fontWeight: 700, fontSize: "11pt" }}>(CAPA)</div>
      </div>
      <div style={{ width: 130, fontSize: "8pt", lineHeight: 1.6 }}>
        <div>{FORM_META.docNo}</div>
        <div>{FORM_META.effectiveDate}</div>
        <div style={{ marginTop: 8 }}>{FORM_META.issueNo}</div>
        <div>{FORM_META.revNo}</div>
        <div style={{ marginTop: 8 }}>
          Page {pageNo} of {pageCount}
        </div>
      </div>
    </div>
  );
}

// ── Cells ─────────────────────────────────────────────────────────────────

const pad: React.CSSProperties = { ...cell, padding: "3px 6px" };

/** A full-width numbered section heading — "1. Problem Description". */
function SectionRow({ title }: { title: string }) {
  return (
    <tr>
      <td colSpan={6} style={{ ...pad, fontWeight: 700 }}>
        {title}
      </td>
    </tr>
  );
}

/** A full-width body row. */
function WideRow({ children }: { children: ReactNode }) {
  return (
    <tr>
      <td colSpan={6} style={{ ...pad, textAlign: "justify" }}>
        {children}
      </td>
    </tr>
  );
}

/** "Label: value" on one line, as the form's inner rows are written. */
function LabelledRow({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <WideRow>
      <span style={{ fontWeight: 600 }}>{label}:</span> {value}
    </WideRow>
  );
}

/** A "Label:" row followed by its numbered list, both inside one cell. */
function ListRow({
  label,
  items,
  bold,
}: {
  label: string;
  items: string[];
  bold?: boolean;
}) {
  return (
    <WideRow>
      <div style={{ fontWeight: bold ? 700 : 600 }}>{label}:</div>
      <ol style={{ margin: "2px 0 0 0", paddingLeft: 28 }}>
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ol>
    </WideRow>
  );
}

/** Paragraphs of a long free-text field, blank lines separating them. */
function Paragraphs({ value }: { value: string | null | undefined }) {
  const paras = (value ?? "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paras.length === 0) return null;
  return (
    <>
      {paras.map((p, i) => (
        <p
          key={i}
          style={{
            margin: i === 0 ? "0 0 8px 0" : "0 0 8px 0",
            textAlign: "justify",
            whiteSpace: "pre-line",
          }}
        >
          {p}
        </p>
      ))}
    </>
  );
}

// ── Page 1 ────────────────────────────────────────────────────────────────

function PageOne({ report }: { report: CapaReport }) {
  const picNames = lines(report.clientPicNames);
  const clientImpacts = lines(report.impactsForClient);
  const lenogImpacts = lines(report.impactsForLenog);
  const failures = lines(report.controlFailures);
  const rootCauses = lines(report.rootCause);

  return (
    <table style={table}>
      <colgroup>
        <col style={{ width: "18%" }} />
        <col style={{ width: "30%" }} />
        <col style={{ width: "10%" }} />
        <col style={{ width: "14%" }} />
        <col style={{ width: "10%" }} />
        <col style={{ width: "18%" }} />
      </colgroup>
      <tbody>
        <tr>
          <td style={pad}>Source of Problem</td>
          <td style={pad}>{report.sourceOfProblem}</td>
          <td style={pad}>CAPA No.</td>
          <td style={{ ...pad, textAlign: "center" }}>{report.capaNo}</td>
          <td style={pad}>Date</td>
          <td style={{ ...pad, textAlign: "center" }}>
            {fmtDate(report.reportDate ?? report.dateIssued)}
          </td>
        </tr>

        <SectionRow title="1. Problem Description" />
        <WideRow>
          <Paragraphs value={report.problemDescription} />
        </WideRow>
        <LabelledRow label="Impact Department" value={report.impactDepartment} />
        <LabelledRow label="Error Detected By" value={report.errorDetectedBy} />
        {picNames.length > 0 && (
          <ListRow label="Client/PIC Name (On-site)" items={picNames} />
        )}
        <LabelledRow
          label="Date of Occurrence"
          value={fmtDate(report.dateOfOccurrence)}
        />
        <LabelledRow
          label="Problem Identified By"
          value={report.problemIdentifiedBy}
        />
        <LabelledRow label="Event Title" value={report.eventTitle} />
        <LabelledRow label="Event Type" value={report.eventType} />
        {(clientImpacts.length > 0 || lenogImpacts.length > 0) && (
          <WideRow>
            {clientImpacts.length > 0 && (
              <>
                <div style={{ fontWeight: 700 }}>Impacts for Client:</div>
                <ol style={{ margin: "2px 0 8px 0", paddingLeft: 28 }}>
                  {clientImpacts.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ol>
              </>
            )}
            {lenogImpacts.length > 0 && (
              <>
                <div style={{ fontWeight: 700 }}>Impact for Lenog Sdn Bhd:</div>
                <ol style={{ margin: "2px 0 0 0", paddingLeft: 28 }}>
                  {lenogImpacts.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ol>
              </>
            )}
          </WideRow>
        )}
        <LabelledRow
          label="Team Tenure & Capacity"
          value={report.teamTenureCapacity}
        />

        <SectionRow title="2. Executive Summary" />
        <WideRow>
          <Paragraphs value={report.executiveSummary} />
        </WideRow>

        <SectionRow title="3. Issue Summary" />
        <WideRow>
          <div
            style={{
              fontWeight: 700,
              textDecoration: "underline",
              marginBottom: 4,
            }}
          >
            Control Failures During the Event
          </div>
          {/* Each line is written "Title: explanation" so the form can set the
              title in bold on its own line, as the source does. */}
          <ol style={{ margin: 0, paddingLeft: 28 }}>
            {failures.map((line, i) => {
              const at = line.indexOf(":");
              const title = at > 0 ? line.slice(0, at) : line;
              const body = at > 0 ? line.slice(at + 1).trim() : "";
              return (
                <li key={i} style={{ marginBottom: 4 }}>
                  <span style={{ fontWeight: 700 }}>{title}:</span>
                  {body && (
                    <div style={{ textAlign: "justify" }}>{body}</div>
                  )}
                </li>
              );
            })}
          </ol>
        </WideRow>
        <WideRow>
          <div
            style={{
              fontWeight: 700,
              textDecoration: "underline",
              marginBottom: 4,
            }}
          >
            Root Cause
          </div>
          <ol style={{ margin: 0, paddingLeft: 28 }}>
            {rootCauses.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ol>
        </WideRow>
      </tbody>
    </table>
  );
}

// ── Page 2 ────────────────────────────────────────────────────────────────

const SMART_LABELS: Array<[keyof SmartFields, string]> = [
  ["specific", "Specific"],
  ["measurable", "Measurable"],
  ["achievable", "Achievable"],
  ["relevant", "Relevant"],
  ["timeBound", "Time-bound"],
];

interface SmartFields {
  specific: string;
  measurable: string;
  achievable: string;
  relevant: string;
  timeBound: string;
}

function PageTwo({ report }: { report: CapaReport }) {
  const corrective = report.correctiveActions ?? [];
  const preventive = report.preventiveActions ?? [];
  const bullets = lines(report.closureBullets);

  const head: React.CSSProperties = { ...pad, fontWeight: 700 };

  return (
    <>
      <table style={{ ...table, marginBottom: 0 }}>
        <colgroup>
          <col style={{ width: "7%" }} />
          <col style={{ width: "61%" }} />
          <col style={{ width: "17%" }} />
          <col style={{ width: "15%" }} />
        </colgroup>
        <tbody>
          <tr>
            <td colSpan={4} style={head}>
              4. Action Summary
            </td>
          </tr>
          <tr>
            <td style={pad}>No.</td>
            <td style={pad}>Corrective Action</td>
            <td style={pad}>By Whom</td>
            <td style={pad}>By Date</td>
          </tr>
          {corrective.map((row, i) => (
            <tr key={i}>
              <td style={{ ...pad, textAlign: "center" }}>{i + 1}.</td>
              <td style={{ ...pad, textAlign: "justify" }}>{row.action}</td>
              <td style={{ ...pad, textAlign: "center" }}>{row.byWhom}</td>
              <td style={{ ...pad, textAlign: "center" }}>{fmtDate(row.byDate)}</td>
            </tr>
          ))}

          <tr>
            <td colSpan={3} style={pad}>
              Whether Preventive Action is required
            </td>
            <td style={{ ...pad, textAlign: "center" }}>
              {report.preventiveRequired ? "YES" : "NO"}
            </td>
          </tr>
          <tr>
            <td style={pad}>No.</td>
            <td style={pad}>Preventive Action</td>
            <td style={pad}>By Whom</td>
            <td style={pad}>By Date</td>
          </tr>
          {preventive.map((row, i) => (
            <tr key={i}>
              <td style={{ ...pad, textAlign: "center" }}>{i + 1}.</td>
              <td style={{ ...pad, textAlign: "justify" }}>
                <div>{row.action}</div>
                {/* The SMART breakdown sits inside the action cell on the
                    form, each label bold and inline with its text. */}
                <div style={{ paddingLeft: 14, marginTop: 2 }}>
                  {SMART_LABELS.map(([key, label]) =>
                    row[key] ? (
                      <div key={key} style={{ textAlign: "justify" }}>
                        <span style={{ fontWeight: 700 }}>{label}:</span>{" "}
                        {row[key]}
                      </div>
                    ) : null,
                  )}
                </div>
              </td>
              <td style={{ ...pad, textAlign: "center" }}>{row.byWhom}</td>
              <td style={{ ...pad, textAlign: "center" }}>{fmtDate(row.byDate)}</td>
            </tr>
          ))}

          <tr>
            <td colSpan={4} style={pad}>
              <span style={{ fontWeight: 600 }}>Closure Remarks</span>{" "}
              {report.closureRemarks}
              {bullets.length > 0 && (
                <ul style={{ margin: "6px 0 0 0", paddingLeft: 24 }}>
                  {bullets.map((b, i) => (
                    <li key={i} style={{ textAlign: "justify", marginBottom: 2 }}>
                      {b}
                    </li>
                  ))}
                </ul>
              )}
            </td>
          </tr>
        </tbody>
      </table>

      {/* Approval sits in its own box on the form, the two halves side by
          side with room to sign between the heading and the name. */}
      <table style={{ ...table, borderTop: "none" }}>
        <colgroup>
          <col style={{ width: "50%" }} />
          <col style={{ width: "50%" }} />
        </colgroup>
        <tbody>
          <tr>
            <td style={{ ...pad, height: 150, verticalAlign: "top" }}>
              <div>Approved By and Date:</div>
              <div style={{ height: 74 }} />
              <div>{report.approvedByName}</div>
              <div>{report.approvedByTitle}</div>
              <div>{fmtDate(report.approvedDate)}</div>
            </td>
            <td style={{ ...pad, verticalAlign: "top" }}>
              <div>Comments:</div>
              <div style={{ whiteSpace: "pre-line", marginTop: 4 }}>
                {report.approverComments}
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

// ── The document ──────────────────────────────────────────────────────────

export function CapaReportDocument({ report }: { report: CapaReport }) {
  const pages = [<PageOne report={report} />, <PageTwo report={report} />];

  return (
    <div style={{ ...documentFont, fontSize: "9pt", lineHeight: 1.2 }}>
      {pages.map((content, i) => (
        <Sheet
          key={`capa-${report.id}-${i}`}
          pageNo={i + 1}
          pageCount={pages.length}
          isLast={i === pages.length - 1}
          header={<Masthead pageNo={i + 1} pageCount={pages.length} />}
          hideFooter
        >
          {content}
        </Sheet>
      ))}
    </div>
  );
}
