import { Fragment } from "react";
import { PPE_CHECKLIST, PPE_ITEM_LABELS } from "@/lib/ppe-checklist";
import {
  ppeItemPhotoUrl,
  ppeRefNo,
  type InspectionRecord,
  type PpeInspectionManpowerRecord,
} from "@/lib/inspection-api";
import lenogLogo from "@/assets/lenog-logo.png";

/**
 * Printable PPE inspection form, built to match LENOG-ISO-HSE-F02 (the
 * toolbox attendance sheet) so the two read as one family of documents:
 * same header band, same detail table, same grey column headings, same
 * hairline borders at the same widths.
 *
 * One block per person, each starting with a name band so a block cannot be
 * mistaken for a continuation of the one above it when the form runs over
 * several pages — and it always does, at twenty-two items per person.
 */

const INK = "#000000";
const HEAD_BG = "#f2f2f2";
const LINE = "#000000";
const ROW_H = 22;

function longDate(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-MY", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

const COMPLIANCE_LABEL: Record<string, string> = {
  yes: "Yes",
  no: "No",
  na: "N/A",
};

const table: React.CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  tableLayout: "fixed",
};
const cell: React.CSSProperties = {
  border: `1px solid ${LINE}`,
  padding: "3px 6px",
  fontSize: 11,
  height: ROW_H,
  verticalAlign: "middle",
};
const label: React.CSSProperties = { ...cell, fontWeight: 700 };
const head: React.CSSProperties = {
  ...cell,
  fontWeight: 700,
  background: HEAD_BG,
  textAlign: "center",
};
const cellCentre: React.CSSProperties = { ...cell, textAlign: "center" };
/** Grey full-width band — section headings and person headings. */
const band: React.CSSProperties = {
  ...cell,
  fontWeight: 700,
  background: HEAD_BG,
};

function FormHeader() {
  return (
    <table style={table}>
      <tbody>
        <tr>
          <td
            style={{
              ...cell,
              width: "23%",
              height: 78,
              textAlign: "center",
              padding: 8,
            }}
          >
            <img
              src={lenogLogo}
              alt="Lenog"
              style={{ width: "92%", objectFit: "contain" }}
            />
          </td>
          <td
            style={{
              ...cell,
              textAlign: "center",
              fontSize: 18,
              fontWeight: 700,
              letterSpacing: 0.3,
            }}
          >
            PPE INSPECTION FORM
          </td>
          <td
            style={{
              ...cell,
              width: "24%",
              textAlign: "center",
              fontSize: 9.5,
              lineHeight: 1.5,
            }}
          >
            Doc No:
            <br />
            LENOG-ISO-HSE-PPE (rev.1)
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/** i, ii, iii… as the paper form numbers its sub-items. */
function romanise(n: number): string {
  return ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"][n - 1] ?? String(n);
}

function PersonBlock({
  person,
  index,
}: {
  person: PpeInspectionManpowerRecord;
  index: number;
}) {
  const byKey = new Map(person.items.map((i) => [i.itemKey, i]));
  // Answers whose item is no longer on the form still have to print — the
  // checklist keys are append-only by convention, not by constraint.
  const orphans = person.items.filter((i) => !PPE_ITEM_LABELS[i.itemKey]);
  const snapshots = person.items.filter((i) => i.photoFileName);

  return (
    <div style={{ marginTop: 16 }}>
      <table style={table}>
        <tbody>
          <tr>
            <td style={{ ...band, width: "6%", textAlign: "center" }}>
              {index + 1}
            </td>
            <td style={{ ...label, width: "12%" }}>Name:</td>
            <td style={cell}>{person.name}</td>
            <td style={{ ...label, width: "10%" }}>NRIC:</td>
            <td style={{ ...cell, width: "22%" }}>{person.nric}</td>
          </tr>
        </tbody>
      </table>

      <table style={{ ...table, marginTop: 6 }}>
        <thead>
          <tr>
            <th style={{ ...head, width: "6%" }}>No</th>
            <th style={head}>Item</th>
            <th style={{ ...head, width: "13%" }}>Compliance</th>
            <th style={{ ...head, width: "26%" }}>Remark</th>
          </tr>
        </thead>
        <tbody>
          {PPE_CHECKLIST.map((group, gIndex) => (
            <Fragment key={group.key}>
              <tr>
                <td style={{ ...band, textAlign: "center" }}>{gIndex + 1}</td>
                <td style={band} colSpan={3}>
                  {group.title}
                </td>
              </tr>
              {group.items.map((item, iIndex) => {
                const answer = byKey.get(item.key);
                return (
                  <tr key={item.key}>
                    <td style={cellCentre}>{romanise(iIndex + 1)}</td>
                    <td style={cell}>{item.label}</td>
                    <td
                      style={{
                        ...cellCentre,
                        fontWeight: answer?.compliance === "no" ? 700 : 400,
                      }}
                    >
                      {answer ? COMPLIANCE_LABEL[answer.compliance] ?? answer.compliance : ""}
                    </td>
                    <td style={cell}>{answer?.remark ?? ""}</td>
                  </tr>
                );
              })}
            </Fragment>
          ))}
          {orphans.map((answer) => (
            <tr key={answer.id}>
              <td style={cellCentre} />
              <td style={{ ...cell, fontStyle: "italic" }}>
                {answer.itemKey} (item no longer on the form)
              </td>
              <td style={cellCentre}>
                {COMPLIANCE_LABEL[answer.compliance] ?? answer.compliance}
              </td>
              <td style={cell}>{answer.remark ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Snapshots follow the person they belong to, captioned with the item
          they evidence — a photo of a finding is meaningless detached from it. */}
      {snapshots.length > 0 && (
        <div style={{ marginTop: 8, breakInside: "avoid", pageBreakInside: "avoid" }}>
          <table style={table}>
            <tbody>
              <tr>
                <td style={band}>Snapshots — {person.name}</td>
              </tr>
            </tbody>
          </table>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 1fr)",
              gap: 6,
              marginTop: 6,
            }}
          >
            {snapshots.map((item) => (
              <div key={item.id}>
                <img
                  src={ppeItemPhotoUrl(item.id)}
                  alt={item.itemKey}
                  style={{
                    width: "100%",
                    height: 140,
                    objectFit: "cover",
                    border: `1px solid ${LINE}`,
                  }}
                />
                <p style={{ fontSize: 8.5, marginTop: 2, lineHeight: 1.3 }}>
                  {PPE_ITEM_LABELS[item.itemKey] ?? item.itemKey}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function PpeInspectionDocument({
  inspection,
  people,
}: {
  inspection: InspectionRecord;
  people: PpeInspectionManpowerRecord[];
}) {
  const totalItems = people.reduce((n, p) => n + p.items.length, 0);
  const nonCompliant = people.reduce(
    (n, p) => n + p.items.filter((i) => i.compliance === "no").length,
    0,
  );

  return (
    <div
      className="bg-white"
      style={{
        width: "760px",
        padding: "26px 30px",
        fontFamily: "Calibri, Carlito, Arial, sans-serif",
        color: INK,
      }}
    >
      <FormHeader />

      <table style={{ ...table, marginTop: 14 }}>
        <tbody>
          <tr>
            <td style={{ ...label, width: "11%" }}>Date:</td>
            <td style={{ ...cell, width: "23%" }}>{longDate(inspection.inspectionDate)}</td>
            <td style={{ ...label, width: "10%" }}>Time:</td>
            <td style={{ ...cell, width: "10%" }}>{inspection.inspectionTime ?? ""}</td>
            <td style={{ ...label, width: "12%" }}>Location:</td>
            <td style={cell}>{inspection.location ?? ""}</td>
          </tr>
          <tr>
            <td style={label} colSpan={2}>
              Reference No:
            </td>
            <td style={{ ...cell, fontWeight: 700 }} colSpan={4}>
              {ppeRefNo(inspection)}
            </td>
          </tr>
          <tr>
            <td style={label} colSpan={2}>
              Led By:
            </td>
            <td style={cell} colSpan={4}>
              {inspection.ledBy ?? inspection.inspectedBy ?? ""}
            </td>
          </tr>
          <tr>
            <td style={label} colSpan={2}>
              Result:
            </td>
            <td style={{ ...cell, fontWeight: 700 }} colSpan={4}>
              {inspection.result === "pass" ? "PASS" : "FAIL"} — {nonCompliant}{" "}
              non-compliance{nonCompliant === 1 ? "" : "s"} out of {totalItems}{" "}
              item{totalItems === 1 ? "" : "s"} checked across {people.length}{" "}
              personnel
            </td>
          </tr>
        </tbody>
      </table>

      {people.map((person, index) => (
        <PersonBlock key={person.id} person={person} index={index} />
      ))}

      <table style={{ ...table, marginTop: 20 }}>
        <tbody>
          <tr>
            <td style={{ ...head, width: "50%" }}>Inspected By</td>
            <td style={head}>Acknowledged By</td>
          </tr>
          <tr>
            <td style={{ ...cell, height: 64, verticalAlign: "bottom" }}>
              Name: {inspection.ledBy ?? inspection.inspectedBy ?? ""}
            </td>
            <td style={{ ...cell, height: 64, verticalAlign: "bottom" }}>Name:</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
