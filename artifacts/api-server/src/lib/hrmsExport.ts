import { asc, eq, isNull } from "drizzle-orm";
import {
  db,
  manpowerTable,
  manpowerPersonalDetailsTable,
  hrManpowerRemarksTable,
  ageFromNric,
} from "@workspace/db";
import { linkedIdentities, manpowerIdentity } from "../routes/manpower";
import { statutoryFor } from "./statutoryTables";
import { identityKey } from "./hrmsSync";

/* ── One-time copy of ODOS's workers into HRMS ────────────────────────────
   HRMS became the master of External Manpower with an empty table, so the
   user had ODOS's contract workers copied across once (2026-10-30). This
   builds the file HRMS's import screen takes; a super admin uploads it there.
   Run by export-hrms-manpower.mjs — there is deliberately no endpoint for it,
   since the file holds every worker's NRIC and salary.

   One record per person: placements sharing an IC are merged, everyone with
   no IC is their own record. `odosManpowerIds` lists every placement merged
   in; HRMS echoes it back on each push, which is how the sync links exactly.
   Placements already linked to HRMS are left out, so a second export only
   carries workers added since, and HRMS skips anything it already has.
*/

export interface HrmsImportRecord {
  odosManpowerIds: number[];
  name: string;
  icNumber: string;
  phone: string;
  position: string;
  attachedTo: string | null;
  contractPic: string;
  basicSalary: string;
  basicEpf?: string;
  basicSocso?: string;
  basicEis?: string;
  contractStartDate: string | null;
  contractEndDate: string | null;
  remark: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isoOrNull = (v: string | null): string | null => {
  const s = v?.slice(0, 10) ?? "";
  return ISO_DATE.test(s) ? s : null;
};
const firstFilled = (...vals: (string | null | undefined)[]): string =>
  vals.find((v) => v != null && v.trim() !== "")?.trim() ?? "";

export async function buildHrmsImport(): Promise<{
  exportedAt: string;
  records: HrmsImportRecord[];
}> {
  const [rows, identities] = await Promise.all([
    db
      .select({
        id: manpowerTable.id,
        name: manpowerTable.name,
        nric: manpowerTable.nric,
        position: manpowerTable.position,
        attachedTo: manpowerTable.attachedTo,
        contractOwner: manpowerTable.contractOwner,
        salary: manpowerTable.salary,
        contractStartDate: manpowerTable.contractStartDate,
        contractEndDate: manpowerTable.contractEndDate,
        phone: manpowerPersonalDetailsTable.telephoneNumber,
        remark: hrManpowerRemarksTable.remark,
        hrmsId: manpowerTable.hrmsId,
      })
      .from(manpowerTable)
      .leftJoin(
        manpowerPersonalDetailsTable,
        eq(manpowerPersonalDetailsTable.manpowerId, manpowerTable.id),
      )
      .leftJoin(hrManpowerRemarksTable, eq(hrManpowerRemarksTable.manpowerId, manpowerTable.id))
      .where(isNull(manpowerTable.discardedAt))
      .orderBy(asc(manpowerTable.id)),
    linkedIdentities(),
  ]);

  type Row = (typeof rows)[number] & { ic: string | null };
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    if (row.hrmsId != null) continue;
    const ic = manpowerIdentity(row.nric, identities.get(row.id)).nric;
    const key = identityKey(ic) ?? `placement:${row.id}`;
    groups.set(key, [...(groups.get(key) ?? []), { ...row, ic }]);
  }

  const records = [...groups.values()].map((placements): HrmsImportRecord => {
    // The placement with the latest contract end supplies position, dates
    // and salary (HRMS's suggestion); an open-ended one counts as latest.
    const primary = [...placements].sort((a, b) => {
      const ae = isoOrNull(a.contractEndDate) ?? "9999-12-31";
      const be = isoOrNull(b.contractEndDate) ?? "9999-12-31";
      return be.localeCompare(ae) || b.id - a.id;
    })[0];
    const others = placements.filter((p) => p !== primary);
    const pick = (f: (p: Row) => string | null) => firstFilled(f(primary), ...others.map(f));

    const start = isoOrNull(primary.contractStartDate);
    let end = isoOrNull(primary.contractEndDate);
    // HRMS refuses an end before the start; there is no telling which is
    // wrong, so the end is dropped for HR to re-key.
    if (start && end && end < start) end = null;

    const salary = primary.salary == null ? null : Number(primary.salary);
    const statutory =
      salary != null && Number.isFinite(salary) && salary > 0
        ? // Employer contributions on basic, by the published Act 452/4/800
          // tables — what ODOS payroll and claims charge. No IC, no age:
          // the under-60 basis, as payroll does.
          statutoryFor(salary, 0, ageFromNric(primary.ic))
        : null;

    return {
      odosManpowerIds: placements.map((p) => p.id),
      name: pick((p) => p.name) || "(no name in ODOS)",
      icNumber: primary.ic?.trim() ?? "",
      phone: pick((p) => p.phone),
      position: pick((p) => p.position),
      attachedTo: pick((p) => p.attachedTo) || null,
      contractPic: pick((p) => p.contractOwner),
      basicSalary: salary != null && Number.isFinite(salary) ? salary.toFixed(2) : "0.00",
      ...(statutory
        ? {
            basicEpf: statutory.epf.toFixed(2),
            basicSocso: statutory.socso.toFixed(2),
            basicEis: statutory.eis.toFixed(2),
          }
        : {}),
      contractStartDate: start,
      contractEndDate: end,
      remark: [...new Set(placements.map((p) => p.remark?.trim()).filter(Boolean))].join(" / "),
    };
  });

  return { exportedAt: new Date().toISOString(), records };
}
