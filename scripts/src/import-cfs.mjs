import { createRequire } from 'module';
import { readFileSync } from 'fs';
import pg from 'pg';
import { fileURLToPath } from 'url';
import path from 'path';

const require = createRequire(import.meta.url);
const xlsx = require('/tmp/node_modules/xlsx');

const { Pool } = pg;

const EXCEL_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../attached_assets/Plant_1_MTCE_Contract_Financial_Summary_1777963604424.xlsx'
);

function xlDate(serial) {
  if (!serial || typeof serial !== 'number') return null;
  const d = new Date(Math.round((serial - 25569) * 86400 * 1000));
  return d.toISOString().split('T')[0];
}

function mapStatus(raw) {
  const s = (raw || '').trim().toLowerCase();
  if (s === 'paid') return 'completed';
  if (s === 'processing') return 'active';
  if (s === 'payment') return 'active';
  return 'pending';
}

function mapType(raw) {
  const t = (raw || '').trim().toLowerCase();
  if (t.includes('manpower') || t.includes('service') || t.includes('material')) return 'cost';
  return 'cost';
}

function toNum(val) {
  const n = parseFloat(val);
  return isNaN(n) ? 0 : n;
}

const wb = xlsx.readFile(EXCEL_PATH);
const ws = wb.Sheets[wb.SheetNames[0]];
const raw = xlsx.utils.sheet_to_json(ws, { header: 1, defval: '' });

// Row 8 = headers, data starts row 9
const rows = raw.slice(9).filter(r => r[0] !== '' && typeof r[0] === 'number');
console.log(`Parsed ${rows.length} data rows from Excel.`);

const records = rows.map(r => ({
  contract_number:   String(r[2] || '').trim() || `QT-${r[0]}`,
  contract_name:     String(r[15] || '').trim().substring(0, 500) || `Contract ${r[0]}`,
  client_vendor:     String(r[9] || '').trim() || 'CTR-00017475',
  contract_type:     mapType(r[12]),
  status:            mapStatus(r[34]),
  start_date:        xlDate(r[17]),
  end_date:          xlDate(r[18]),
  contract_value:    toNum(r[3]),
  budget_amount:     toNum(r[7]),
  actual_spend:      toNum(r[27]),
  committed_spend:   toNum(r[30]),
  forecasted_spend:  toNum(r[3]),
  currency:          'MYR',
  department:        String(r[14] || '').trim() || null,
  project_code:      String(r[10] || '').trim() || null,
  description:       String(r[15] || '').trim() || null,
  notes:             [
    r[12] ? `Type: ${String(r[12]).trim()}` : '',
    r[13] ? `Job Type: ${String(r[13]).trim()}` : '',
    r[5]  ? `PO No: ${r[5]}` : '',
    r[7]  ? `PO Value: ${toNum(r[7]).toFixed(2)}` : '',
    r[24] ? `Invoice No: ${String(r[24]).trim()}` : '',
    r[36] ? `Remark: ${String(r[36]).trim()}` : '',
  ].filter(Boolean).join(' | ') || null,
}));

// APP_DATABASE_URL first — see lib/db/src/env.ts for why.
const pool = new Pool({
  connectionString: process.env.APP_DATABASE_URL || process.env.DATABASE_URL,
});

async function run() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Clear existing data
    const { rowCount: deleted } = await client.query('DELETE FROM contracts');
    console.log(`Cleared ${deleted} existing rows.`);

    // Insert in batches of 100
    const BATCH = 100;
    let inserted = 0;
    for (let i = 0; i < records.length; i += BATCH) {
      const batch = records.slice(i, i + BATCH);
      const cols = [
        'contract_number','contract_name','client_vendor','contract_type','status',
        'start_date','end_date','contract_value','budget_amount','actual_spend',
        'committed_spend','forecasted_spend','currency','department','project_code',
        'description','notes'
      ];
      const placeholders = batch.map((_, bi) =>
        `(${cols.map((_, ci) => `$${bi * cols.length + ci + 1}`).join(', ')})`
      ).join(', ');
      const values = batch.flatMap(rec => cols.map(c => rec[c] ?? null));
      await client.query(
        `INSERT INTO contracts (${cols.join(', ')}) VALUES ${placeholders}`,
        values
      );
      inserted += batch.length;
      process.stdout.write(`\rInserted ${inserted}/${records.length}...`);
    }

    await client.query('COMMIT');
    console.log(`\nDone. ${inserted} contracts imported.`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Import failed, rolled back:', err.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

run();
