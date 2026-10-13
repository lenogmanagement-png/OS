/** Add the MCS snapshot columns and reconcile legacy records without repricing.
 * Defaults to a read-only preview. Run with --apply to commit the reviewed plan.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pool, type McsClaimLine } from "@workspace/db";
import { matchingLegacyLines } from "@workspace/db/mcs-claims";

type LegacyContract = {
  id: number; srf_reference: string | null; sor_type: string;
  mcs_doc_status: string | null; claim_status: string; mcs_approved: boolean;
  invoice_status: string; invoice_approved: boolean; mcs_claim_value: string | null;
  job_completion_lines: McsClaimLine[] | null;
};

const apply = process.argv.includes("--apply");
const client = await pool.connect();
try {
  await client.query(apply ? "BEGIN" : "BEGIN READ ONLY");
  await client.query("SET LOCAL statement_timeout = '30s'");
  if (apply) await client.query("LOCK TABLE contracts IN SHARE ROW EXCLUSIVE MODE");
  const { rows } = await client.query<LegacyContract>(`
    SELECT c.id,c.srf_reference,p.sor_type,c.mcs_doc_status,c.claim_status,
           c.mcs_approved,c.invoice_status,c.invoice_approved,c.mcs_claim_value,c.job_completion_lines
    FROM contracts c JOIN contracts p ON p.id=c.parent_contract_id
    WHERE c.mcs_approved IS DISTINCT FROM (c.mcs_doc_status='Approved' IS TRUE)
       OR c.invoice_approved IS DISTINCT FROM (c.invoice_status='Approved')
       OR (p.sor_type='Direct SoR' AND c.mcs_doc_status='Approved'
           AND jsonb_array_length(coalesce(c.job_completion_lines,'[]'::jsonb))=0)
    ORDER BY c.id
  `);
  const plan = [];
  for (const row of rows) {
    let status = row.mcs_doc_status;
    let lines: McsClaimLine[] | null = null;
    let sheetId: number | null = null;
    let overrides: Record<string, number> = {};
    let needsReview = false;
    if (row.sor_type === "Direct SoR" && status === "Approved" && !row.job_completion_lines?.length) {
      const invoices = await client.query(`
        SELECT worker_name AS "workerName",coalesce(parent_position,position,'') AS "parentPosition",
          item_code AS "itemCode",rate_type AS "rateType",qty::float8 AS qty,uom,
          duration::float8 AS duration,coalesce(duration_unit,'') AS "durationUnit",unit_price::float8 AS "unitPrice"
        FROM manpower_proposals WHERE contract_id=$1 AND category='invoice' ORDER BY id
      `, [row.id]);
      lines = matchingLegacyLines(row.mcs_claim_value, invoices.rows);
      if (!lines) { status = null; needsReview = true; }
      else {
        const periods = await client.query<{ id: number }>(`
          SELECT id FROM mcs_sheets m WHERE contract_id=$1
          AND EXISTS(SELECT 1 FROM timesheet_entries e WHERE e.mcs_sheet_id=m.id)
        `, [row.id]);
        if (periods.rows.length === 1) {
          sheetId = periods.rows[0].id;
          const mapping = await client.query<{ entry_id: number; line_id: number; worker: string; rate: string }>(`
            SELECT e.id AS entry_id,l.id AS line_id,lower(trim(e.worker_name)) AS worker,l.label AS rate
            FROM timesheet_entries e
            JOIN direct_sor_items d ON d.contract_id=(SELECT parent_contract_id FROM contracts WHERE id=$1)
              AND lower(trim(d.item_description))=lower(trim(e.position))
            JOIN direct_sor_lines l ON l.direct_sor_item_id=d.id
            WHERE e.mcs_sheet_id=$2
          `, [row.id, sheetId]);
          for (const line of lines) {
            const matches = mapping.rows.filter((m) => m.worker === line.workerName.trim().toLowerCase() && m.rate === line.rateType);
            if (matches.length === 1) overrides[`entry:${matches[0].entry_id}:direct:${matches[0].line_id}`] = line.qty * line.duration;
          }
        }
      }
    }
    plan.push({ before: row, status, mcsApproved: status === "Approved", invoiceApproved: row.invoice_status === "Approved", lines, sheetId, overrides, needsReview });
  }
  console.log(JSON.stringify({
    apply, records: plan.length,
    restoredClaims: plan.filter((item) => item.lines).map((item) => ({ id: item.before.id, reference: item.before.srf_reference, value: item.before.mcs_claim_value })),
    requireReview: plan.filter((item) => item.needsReview).map((item) => item.before.id),
    approvalFlagsCorrected: plan.filter((item) => item.mcsApproved !== item.before.mcs_approved || item.invoiceApproved !== item.before.invoice_approved).length,
  }, null, 2));
  if (!apply) await client.query("ROLLBACK");
  else {
    const backupDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../tmp");
    await mkdir(backupDir, { recursive: true });
    const backup = resolve(backupDir, `mcs-workflow-repair-${new Date().toISOString().replaceAll(":", "-")}.json`);
    await writeFile(backup, JSON.stringify(plan, null, 2), { mode: 0o600 });
    await client.query("ALTER TABLE mcs_sheets ADD COLUMN IF NOT EXISTS claim_overrides jsonb, ADD COLUMN IF NOT EXISTS claim_snapshot jsonb");
    for (const item of plan) {
      const row = item.before;
      await client.query(`
        UPDATE contracts SET mcs_doc_status=$2,mcs_approved=$3,invoice_approved=$4,
          job_completion_lines=coalesce($5::jsonb,job_completion_lines),updated_at=now()
        WHERE id=$1
      `, [row.id, item.status, item.mcsApproved, item.invoiceApproved, item.lines ? JSON.stringify(item.lines) : null]);
      if (item.lines && item.sheetId) {
        await client.query("UPDATE mcs_sheets SET claim_snapshot=$2::jsonb,claim_overrides=$3::jsonb WHERE id=$1 AND claim_snapshot IS NULL", [
          item.sheetId, JSON.stringify({ value: Number(row.mcs_claim_value), lines: item.lines, acceptedAt: new Date().toISOString(), acceptedByUserId: null, acceptedByName: "Restored from matching saved invoice", dirty: false }),
          JSON.stringify(item.overrides),
        ]);
      }
      await client.query(`INSERT INTO activity_log(entity_type,entity_id,entity_label,action,summary,actor)
        VALUES('srf',$1,$2,'updated',$3,'MCS workflow repair')`, [row.id, row.srf_reference,
        item.lines ? `Restored missing Final Claim lines from the matching saved invoice; accepted amount ${row.mcs_claim_value} preserved.`
          : item.needsReview ? "Missing Final Claim breakdown requires review and fresh finalisation; existing amount preserved."
            : `Aligned approval flags with saved document status (MCS: ${row.mcs_approved} → ${item.mcsApproved}; invoice: ${row.invoice_approved} → ${item.invoiceApproved}).`]);
    }
    await client.query("COMMIT");
    console.log(`Committed. Backup: ${backup}`);
  }
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  client.release();
  await pool.end();
}
