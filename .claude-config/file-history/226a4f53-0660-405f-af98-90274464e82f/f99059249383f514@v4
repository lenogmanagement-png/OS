import { toolboxPhotoUrl, type ToolboxMeeting } from "@/lib/toolbox-api";
import { TOOLBOX_CHECKLIST, checklistKey } from "@/lib/toolbox-checklist";
import lenogHeader from "@/assets/lenog-header.jpg";

const INK = "#1a1a1a";
const SOFT = "#4b5563";
const LINE = "#9ca3af";
const HEAD_BG = "#eceff1";

/** Blank rows so a printed sheet always has room to add a name by hand. */
const MIN_PRINTED_ROWS = 20;
/** The paper form numbers three topic lines whether or not they are used. */
const MIN_TOPIC_ROWS = 3;

function longDate(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-MY", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

function dayName(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-MY", { weekday: "long" });
}

const box: React.CSSProperties = {
  border: `1px solid ${INK}`,
  padding: "3px 6px",
  fontSize: 10,
};
const boxLabel: React.CSSProperties = { ...box, fontWeight: 700, background: HEAD_BG };
const th: React.CSSProperties = {
  ...box,
  fontWeight: 700,
  background: HEAD_BG,
  textAlign: "center",
};

/** The form's letterhead: logo, title, and the controlled document number. */
function FormHeader() {
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
      <tbody>
        <tr>
          <td style={{ ...box, width: "22%", textAlign: "center", padding: 6 }}>
            <img src={lenogHeader} alt="Lenog" style={{ width: "100%", objectFit: "contain" }} />
          </td>
          <td style={{ ...box, textAlign: "center", fontSize: 14, fontWeight: 700 }}>
            TOOLBOX ATTENDANCE FORM
          </td>
          <td style={{ ...box, width: "24%", textAlign: "center", fontSize: 8 }}>
            Doc No:
            <br />
            LENOG-ISO-HSE-F02 (rev.1)
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export function ToolboxMeetingDocument({ meeting }: { meeting: ToolboxMeeting }) {
  const blanks = Math.max(0, MIN_PRINTED_ROWS - meeting.attendees.length);
  const topicRows = Math.max(MIN_TOPIC_ROWS, meeting.topics.length);
  const ticked = new Set(meeting.checklist);

  return (
    <div
      className="bg-white"
      style={{ width: "760px", padding: 24, fontFamily: "Arial, sans-serif", color: INK }}
    >
      {/* ── Page 1: attendance ─────────────────────────────────────────── */}
      <FormHeader />

      <table
        style={{
          width: "100%",
          borderCollapse: "collapse",
          tableLayout: "fixed",
          marginTop: 10,
        }}
      >
        <tbody>
          <tr>
            <td style={{ ...boxLabel, width: "10%" }}>Date:</td>
            <td style={{ ...box, width: "23%" }}>{longDate(meeting.meetingDate)}</td>
            <td style={{ ...boxLabel, width: "10%" }}>Time:</td>
            <td style={{ ...box, width: "15%" }}>{meeting.meetingTime ?? ""}</td>
            <td style={{ ...boxLabel, width: "12%" }}>Location:</td>
            <td style={box}>{meeting.location ?? ""}</td>
          </tr>
          <tr>
            <td style={{ ...boxLabel, textAlign: "center" }} colSpan={2}>
              Title:
            </td>
            <td style={{ ...box, fontWeight: 700 }} colSpan={4}>
              Daily Attendance Form / TBM
            </td>
          </tr>
        </tbody>
      </table>

      <table
        style={{
          width: "100%",
          borderCollapse: "collapse",
          tableLayout: "fixed",
          marginTop: 10,
        }}
      >
        <thead>
          <tr>
            <th style={{ ...th, width: "10%" }}>No.</th>
            <th style={th}>Topics:</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: topicRows }, (_, i) => (
            <tr key={i}>
              <td style={{ ...box, textAlign: "center", fontWeight: 700 }}>{i + 1}</td>
              <td style={{ ...box, height: 18 }}>{meeting.topics[i] ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* One list, no team blocks — replaced by the Type column. */}
      <table
        style={{
          width: "100%",
          borderCollapse: "collapse",
          tableLayout: "fixed",
          marginTop: 12,
        }}
      >
        <thead>
          <tr>
            <th style={{ ...th, width: "7%" }}>No</th>
            <th style={th}>Name</th>
            <th style={{ ...th, width: "16%" }}>IC</th>
            <th style={{ ...th, width: "17%" }}>Type</th>
            <th style={{ ...th, width: "17%" }}>Signature</th>
            <th style={{ ...th, width: "17%" }}>Remark</th>
          </tr>
        </thead>
        <tbody>
          {meeting.attendees.map((a, i) => (
            <tr key={a.id}>
              <td style={{ ...box, textAlign: "center" }}>{i + 1}</td>
              <td style={box}>{a.name}</td>
              <td style={box}>{a.nric}</td>
              <td style={box}>
                {a.manpowerType === "freelance" ? "Freelance" : "Contract"}
              </td>
              <td style={{ ...box, height: 20 }} />
              <td style={box}>{a.position ?? ""}</td>
            </tr>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <tr key={`blank-${i}`}>
              <td style={{ ...box, textAlign: "center" }}>
                {meeting.attendees.length + i + 1}
              </td>
              <td style={{ ...box, height: 20 }} />
              <td style={box} />
              <td style={box} />
              <td style={box} />
              <td style={box} />
            </tr>
          ))}
        </tbody>
      </table>

      {/* ── Page 2 of the paper form (the freelance continuation list) is
             deliberately not reproduced: everyone is in the single list
             above, distinguished by the Type column. ──────────────────── */}

      {/* ── Page 3: briefing checklist ─────────────────────────────────── */}
      <div style={{ breakBefore: "page", pageBreakBefore: "always", paddingTop: 8 }}>
        <FormHeader />

        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            tableLayout: "fixed",
            marginTop: 10,
          }}
        >
          <tbody>
            <tr>
              <td style={{ ...boxLabel, width: "12%" }}>Date</td>
              <td style={{ ...box, width: "21%" }}>{longDate(meeting.meetingDate)}</td>
              <td style={{ ...boxLabel, width: "12%" }}>Day</td>
              <td style={{ ...box, width: "21%" }}>{dayName(meeting.meetingDate)}</td>
              <td style={{ ...boxLabel, width: "12%" }}>Time</td>
              <td style={box}>{meeting.meetingTime ?? ""}</td>
            </tr>
            <tr>
              <td style={boxLabel}>WL/WS</td>
              <td style={box}>{meeting.wlWs ?? meeting.ledBy ?? ""}</td>
              <td style={boxLabel}>Attendees</td>
              <td style={box} colSpan={3}>
                {meeting.attendees.length}
              </td>
            </tr>
          </tbody>
        </table>

        {TOOLBOX_CHECKLIST.map((pair, i) => (
          <table
            key={i}
            style={{
              width: "100%",
              borderCollapse: "collapse",
              tableLayout: "fixed",
              marginTop: 10,
              breakInside: "avoid",
              pageBreakInside: "avoid",
            }}
          >
            <thead>
              <tr>
                <th style={{ ...th, width: "6%" }} />
                <th style={{ ...th, textAlign: "left" }}>{pair.left.section}</th>
                <th style={{ ...th, width: "6%" }} />
                <th style={{ ...th, textAlign: "left" }}>{pair.right.section}</th>
              </tr>
            </thead>
            <tbody>
              {Array.from(
                { length: Math.max(pair.left.items.length, pair.right.items.length) },
                (_, r) => {
                  const l = pair.left.items[r];
                  const rt = pair.right.items[r];
                  return (
                    <tr key={r}>
                      <td style={{ ...box, textAlign: "center", fontWeight: 700 }}>
                        {l && ticked.has(checklistKey(pair.left.section, l)) ? "✓" : ""}
                      </td>
                      <td style={box}>{l ?? ""}</td>
                      <td style={{ ...box, textAlign: "center", fontWeight: 700 }}>
                        {rt && ticked.has(checklistKey(pair.right.section, rt)) ? "✓" : ""}
                      </td>
                      <td style={box}>{rt ?? ""}</td>
                    </tr>
                  );
                },
              )}
            </tbody>
          </table>
        ))}

        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            tableLayout: "fixed",
            marginTop: 10,
            breakInside: "avoid",
            pageBreakInside: "avoid",
          }}
        >
          <thead>
            <tr>
              <th style={{ ...th, textAlign: "left" }}>Other Topics:</th>
            </tr>
          </thead>
          <tbody>
            {(() => {
              const lines = (meeting.otherTopics ?? "")
                .split("\n")
                .filter((l) => l.trim());
              const rows = Math.max(5, lines.length);
              return Array.from({ length: rows }, (_, i) => (
                <tr key={i}>
                  <td style={{ ...box, height: 18 }}>{lines[i] ?? ""}</td>
                </tr>
              ));
            })()}
          </tbody>
        </table>

        <div style={{ display: "flex", gap: 40, marginTop: 24 }}>
          <div style={{ flex: 1 }}>
            <div style={{ borderBottom: `1px solid ${INK}`, height: 34 }} />
            <p style={{ fontSize: 9, color: SOFT, marginTop: 3 }}>
              Conducted By{meeting.ledBy ? ` — ${meeting.ledBy}` : ""}
            </p>
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ borderBottom: `1px solid ${INK}`, height: 34 }} />
            <p style={{ fontSize: 9, color: SOFT, marginTop: 3 }}>Verified By</p>
          </div>
        </div>
      </div>

      {meeting.photos.length > 0 && (
        <div
          style={{
            breakBefore: "page",
            pageBreakBefore: "always",
            paddingTop: 8,
          }}
        >
          <FormHeader />
          <p
            style={{
              fontSize: 11,
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: 0.5,
              marginTop: 10,
              marginBottom: 8,
            }}
          >
            Photographic Evidence
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {meeting.photos.map((p) => (
              <img
                key={p.id}
                src={toolboxPhotoUrl(p.id)}
                alt={p.originalName}
                style={{
                  width: "100%",
                  height: 200,
                  objectFit: "cover",
                  border: `1px solid ${LINE}`,
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
