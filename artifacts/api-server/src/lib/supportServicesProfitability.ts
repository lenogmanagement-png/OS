import { eq, inArray } from "drizzle-orm";
import {
  db,
  contractsTable,
  manpowerTable,
  employeesTable,
  ageFrom,
  ageFromNric,
  supportServicesPayrollLinesTable,
  manpowerProposalsTable,
  supportServicesClaimLinesTable,
  supportServicesCostPlansTable,
} from "@workspace/db";
import {
  supportServicesProfitability,
  type SupportServicesProfitability,
} from "@workspace/db/support-services-cost-plans";

import { supportServicesInvoiceBreakdown } from "./supportServicesInvoiceBreakdown";
import { statutoryFor } from "./statutoryTables";

type Contract = typeof contractsTable.$inferSelect;
const workerKey = (name: string | null | undefined) =>
  (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const isManagementFee = (rate: string | null) =>
  ["monthly management fee", "management fee"].includes(
    (rate ?? "").trim().toLowerCase(),
  );
const num = (value: unknown) => Number(value) || 0;
const claimWorkerKey = (name: string | null | undefined) =>
  (name ?? "").trim().toLowerCase();
const isOvertime = (rate: string | null) =>
  ["normal ot hours", "sun/ph ot hours"].includes(
    (rate ?? "").trim().toLowerCase(),
  );
const round2 = (value: number) => Math.round(value * 100) / 100;

/** Batched read-time calculation: cost plan edits never rewrite payroll or invoices. */
export async function loadSupportServicesProfitability(
  rows: Contract[],
): Promise<Map<number, SupportServicesProfitability>> {
  const result = new Map<number, SupportServicesProfitability>();
  const parentIds = [
    ...new Set(
      rows.flatMap((row) =>
        row.parentContractId ? [row.parentContractId] : [],
      ),
    ),
  ];
  if (!parentIds.length) return result;
  const parents = await db
    .select({ id: contractsTable.id, sorType: contractsTable.sorType })
    .from(contractsTable)
    .where(inArray(contractsTable.id, parentIds));
  const supportParents = parents
    .filter((parent) => parent.sorType === "Support Services SoR")
    .map((parent) => parent.id);
  const supportSet = new Set(supportParents);
  const srfs = rows.filter(
    (row) => row.parentContractId && supportSet.has(row.parentContractId),
  );
  if (!srfs.length) return result;
  const srfIds = srfs.map((row) => row.id);
  const [plans, roster, claims, proposals, payroll] = await Promise.all([
    db
      .select()
      .from(supportServicesCostPlansTable)
      .where(inArray(supportServicesCostPlansTable.contractId, supportParents)),
    db
      .select({
        id: manpowerTable.id,
        contractId: manpowerTable.contractId,
        name: manpowerTable.name,
        nric: manpowerTable.nric,
        dateOfBirth: employeesTable.dateOfBirth,
        discardedAt: manpowerTable.discardedAt,
      })
      .from(manpowerTable)
      .leftJoin(employeesTable, eq(manpowerTable.employeeId, employeesTable.id))
      .where(inArray(manpowerTable.contractId, supportParents)),
    db
      .select()
      .from(supportServicesClaimLinesTable)
      .where(inArray(supportServicesClaimLinesTable.contractId, srfIds)),
    db
      .select()
      .from(manpowerProposalsTable)
      .where(inArray(manpowerProposalsTable.contractId, srfIds)),
    db
      .select()
      .from(supportServicesPayrollLinesTable)
      .where(inArray(supportServicesPayrollLinesTable.contractId, srfIds)),
  ]);
  const byParent = new Map(
    plans.map((plan) => [plan.contractId, plan.categories]),
  );
  for (const srf of srfs) {
    const invoice = proposals.filter(
      (line) => line.contractId === srf.id && line.category === "invoice",
    );
    const claim = claims.filter((line) => line.contractId === srf.id);
    const quotation = proposals.filter(
      (line) => line.contractId === srf.id && line.category === "quotation",
    );
    const feeSource = invoice.length
      ? "invoice"
      : claim.length
        ? "claim"
        : "quotation";
    const lines =
      feeSource === "invoice"
        ? invoice
        : feeSource === "claim"
          ? claim
          : quotation;
    // Claims derive statutory contributions live (or use payroll's locked
    // employer figures). Mirror the claim reader rather than its stale stored qty.
    const amounts = lines.map((line) =>
      "unitQty" in line
        ? round2(num(line.unitPrice) * num(line.unitQty))
        : num(line.totalAmount),
    );
    if (feeSource === "claim") {
      const workers = new Map<string, number[]>();
      lines.forEach((line, index) => {
        const key = claimWorkerKey(line.workerName);
        workers.set(key, [...(workers.get(key) ?? []), index]);
      });
      for (const [key, indices] of workers) {
        const statutoryIndex = indices.find(
          (index) => lines[index].rateType === "Statutory Contribution",
        );
        if (statutoryIndex == null) continue;
        const sum = (match: (rate: string | null) => boolean) =>
          indices.reduce(
            (total, index) =>
              total + (match(lines[index].rateType) ? amounts[index] : 0),
            0,
          );
        const basic = sum((rate) => rate === "Basic Salary");
        const ot = sum(isOvertime);
        const person = roster.find(
          (person) =>
            person.contractId === srf.parentContractId &&
            person.discardedAt == null &&
            claimWorkerKey(person.name) === key,
        );
        const age = person
          ? (ageFromNric(person.nric) ?? ageFrom(person.dateOfBirth ?? null))
          : null;
        const frozen = payroll.find(
          (row) =>
            row.contractId === srf.id &&
            row.statutoryLocked &&
            claimWorkerKey(row.workerName === "—" ? "" : row.workerName) ===
              key,
        );
        amounts[statutoryIndex] = frozen
          ? round2(
              num(frozen.emplyrEpf) +
                num(frozen.emplyrSocso) +
                num(frozen.emplyrEis),
            )
          : statutoryFor(basic, basic > 0 ? ot : 0, age).total;
      }
    }
    const sumLines = (match: (rate: string | null) => boolean) =>
      lines.reduce(
        (total, line, index) =>
          total + (match(line.rateType) ? amounts[index] : 0),
        0,
      );
    const managementFee = sumLines(isManagementFee);
    const labour = {
      basicSalary: sumLines((rate) => rate === "Basic Salary"),
      statutoryContribution: sumLines(
        (rate) => rate === "Statutory Contribution",
      ),
      overtimeCost: sumLines(isOvertime),
    };
    const categories = byParent.get(srf.parentContractId!);
    // Explicit roster IDs are authoritative. Older SRFs carry names instead;
    // only unambiguous exact names in this contract can resolve to roster IDs.
    let ids = srf.monthlyManpowerIds ?? [];
    if (!ids.length) {
      const names = new Set(
        [
          ...lines.map((line) => workerKey(line.workerName)),
          ...(srf.manpowerRows ?? []).map((person) => workerKey(person.name)),
        ].filter(Boolean),
      );
      const people = new Map(
        roster
          .filter((person) => person.contractId === srf.parentContractId)
          .map((person) => [person.id, workerKey(person.name)]),
      );
      // Saved assignment names also preserve identity after roster deletion/rename.
      for (const category of Object.values(categories ?? {}))
        for (const person of category.manpower) {
          if (!people.has(person.manpowerId))
            people.set(person.manpowerId, workerKey(person.name));
        }
      ids = [...people]
        .filter(
          ([, name]) =>
            names.has(name) &&
            [...people.values()].filter((other) => other === name).length === 1,
        )
        .map(([id]) => id);
    }
    result.set(
      srf.id,
      {
        ...supportServicesProfitability(
          categories,
          ids,
          managementFee,
          feeSource,
          labour,
        ),
        invoiceBreakdown: supportServicesInvoiceBreakdown(invoice),
      },
    );
  }
  return result;
}
