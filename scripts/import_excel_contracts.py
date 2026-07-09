#!/usr/bin/env python3
"""Import Plant 1 MTCE Contract Financial Summary into the contract management DB."""

import os
import openpyxl
import psycopg2
from datetime import datetime, date

DB_URL = os.environ["DATABASE_URL"]
EXCEL_PATH = "attached_assets/Plant_1_MTCE_Contract_Financial_Summary_1783565866852.xlsx"


def to_date_str(val):
    if val is None:
        return None
    if isinstance(val, (datetime, date)):
        return val.strftime("%Y-%m-%d")
    if isinstance(val, str):
        v = val.strip()
        if not v:
            return None
        return v
    return str(val)


def to_num(val):
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val)
    try:
        s = str(val).strip().replace(",", "")
        if not s:
            return None
        return float(s)
    except ValueError:
        return None


def to_str(val):
    if val is None:
        return None
    s = str(val).strip()
    return s if s else None


def normalize_type(val):
    v = to_str(val)
    if not v:
        return "Manpower Supply"
    # Clean up spacing
    v = v.strip()
    mapping = {
        "Manpower Supply": "Manpower Supply",
        "Manpower supply": "Manpower Supply",
        " Manpower Supply ": "Manpower Supply",
        "Manpower Supply ": "Manpower Supply",
        "Monthly Manpower": "Monthly Manpower",
        "Service": "Service",
        "Service ": "Service",
        "Material": "Material",
        "Material ": "Material",
    }
    return mapping.get(v, v)


def normalize_job_type(val):
    v = to_str(val)
    if not v:
        return "LAP"
    v = v.strip()
    mapping = {
        "E-Work": "E-Work",
        "LAP": "LAP",
        "LAP ": "LAP",
        "Unplanned": "Unplanned",
        "Unplanned ": "Unplanned",
        "Turnaround": "Turnaround",
        "Pitstop": "Pitstop",
        "Shutdown": "Shutdown",
    }
    return mapping.get(v, v)


def normalize_section(val):
    v = to_str(val)
    if not v:
        return "Mechanical"
    v = v.strip()
    mapping = {
        "Mechanical": "Mechanical",
        "Mechanical ": "Mechanical",
        "Mech": "Mechanical",
        "Mech ": "Mechanical",
        "Electrical": "Electrical",
        "Electrical ": "Electrical",
        "Rotating": "Rotating",
        "Rotating ": "Rotating",
        "Instrument": "Instrument",
        "Instrument ": "Instrument",
        "Workshop": "Workshop",
        "Workshop ": "Workshop",
        "Painting": "Painting",
        "Painting ": "Painting",
        "Insulation": "Insulation",
        "Insulation ": "Insulation",
        "Scaffolding": "Scaffolding",
        "Scaffolding ": "Scaffolding",
        "TACS": "TACS",
        "TACS ": "TACS",
        "TSD": "TSD",
        "TSD ": "TSD",
        "HSE": "HSE",
        "HSE ": "HSE",
        "Operation": "Operation",
        "Operation ": "Operation",
        "Reliability": "Reliability",
        "Reliability ": "Reliability",
        "P&S": "P&S",
        "P&S ": "P&S",
        "CCA": "CCA",
        "CCA ": "CCA",
        "Civil": "Civil",
        "Civil ": "Civil",
        "Warehouse": "Warehouse",
        "Warehouse ": "Warehouse",
        "GP": "GP",
        "Admin": "Admin",
        "MTCE": "MTCE",
        "MTCE ": "MTCE",
    }
    return mapping.get(v, v)


def normalize_payment_status(val):
    v = to_str(val)
    if not v:
        return None
    mapping = {
        "Paid": "Paid",
        "Processing": "Processing",
        "Payment": "Payment",
        "Pending": "Pending",
    }
    return mapping.get(v, v)


def normalize_srf_submission(val):
    v = to_str(val)
    if not v:
        return None
    if "Cancelled" in v:
        return "Cancelled"
    if "Completed" in v:
        return "Completed"
    return v


def normalize_job_completed(val):
    v = to_str(val)
    if not v:
        return None
    if v.lower() in ("yes", "y"):
        return "Yes"
    if v.lower() in ("no", "n"):
        return "No"
    return v


def normalize_mcs_doc_status(val):
    v = to_str(val)
    if not v:
        return None
    mapping = {
        "Signed": "Signed",
        "Pending Approval": "Pending Approval",
        "Approved": "Approved",
    }
    return mapping.get(v, v)


def normalize_cwc_approval(val):
    v = to_str(val)
    if not v:
        return None
    if v.lower() in ("yes", "y"):
        return "Yes"
    if v.lower() in ("no", "n"):
        return "No"
    return v


def parse_row(row):
    """Parse an Excel row into a dict matching the contracts schema."""
    return {
        "plant": to_str(row[1]),
        "quotationNo": to_str(row[2]) or f"AUTO-{datetime.now().strftime('%Y%m%d%H%M%S')}",
        "quotationValue": to_num(row[3]),
        "quotationDate": to_date_str(row[4]),
        "poNo": to_str(row[5]),
        "initialPoValue": to_num(row[6]),
        "poValue": to_num(row[7]),
        "poDate": to_date_str(row[8]),
        "ctrNumber": to_str(row[9]),
        "srfReference": to_str(row[10]),
        "srfDate": to_date_str(row[11]),
        "type": normalize_type(row[12]),
        "jobType": normalize_job_type(row[13]),
        "section": normalize_section(row[14]),
        "description": to_str(row[15]),
        "requester": to_str(row[16]),
        "dateStart": to_date_str(row[17]),
        "dateEnd": to_date_str(row[18]),
        "jobCompleted": normalize_job_completed(row[19]),
        "tsFromWorker": to_date_str(row[20]),
        "mcsDocStatus": normalize_mcs_doc_status(row[21]),
        "cwcApproval": normalize_cwc_approval(row[22]),
        "srfSubmission": normalize_srf_submission(row[23]),
        "invoiceNo": to_str(row[24]),
        "invoiceDate": to_date_str(row[25]),
        "scSubmissionDate": to_date_str(row[26]),
        "invoiceAmount": to_num(row[27]),
        "cost": to_num(row[28]),
        "miscCost": to_num(row[29]),
        "erpDate": to_date_str(row[33]),
        "paymentStatus": normalize_payment_status(row[34]),
        "expectedPayment": to_date_str(row[35]),
        "remark": to_str(row[36]),
    }


def create_parent_contract(conn, ctr_number):
    """Create a parent (master) contract for the given CTR number."""
    cur = conn.cursor()
    # Check if parent already exists
    cur.execute(
        "SELECT id FROM contracts WHERE ctr_number = %s AND parent_contract_id IS NULL",
        (ctr_number,),
    )
    existing = cur.fetchone()
    if existing:
        cur.close()
        return existing[0]

    # Insert parent contract
    cur.execute(
        """
        INSERT INTO contracts (
            parent_contract_id, plant, ctr_number, quotation_no, quotation_value,
            type, contractor_name, client, created_at, updated_at
        ) VALUES (
            NULL, 'P1', %s, 'IMPORTED', 0,
            'Manpower Supply', 'LENOG SDN BHD', 'PETRONAS', NOW(), NOW()
        ) RETURNING id
        """,
        (ctr_number,),
    )
    parent_id = cur.fetchone()[0]
    conn.commit()
    cur.close()
    print(f"Created parent contract id={parent_id} for {ctr_number}")
    return parent_id


def insert_child_records(conn, parent_id, records):
    """Bulk insert child SRF records."""
    cur = conn.cursor()

    # First, clear existing child records for this parent
    cur.execute(
        "DELETE FROM contracts WHERE parent_contract_id = %s",
        (parent_id,),
    )
    deleted = cur.rowcount
    if deleted:
        print(f"Cleared {deleted} existing child records for parent {parent_id}")

    insert_sql = """
        INSERT INTO contracts (
            parent_contract_id, plant, quotation_no, quotation_value, quotation_date,
            po_no, initial_po_value, po_value, po_date, ctr_number, srf_reference,
            srf_date, type, job_type, section, description, requester, date_start,
            date_end, job_completed, ts_from_worker, mcs_doc_status, cwc_approval,
            srf_submission, invoice_no, invoice_date, sc_submission_date, invoice_amount,
            cost, misc_cost, erp_date, payment_status, expected_payment, remark,
            created_at, updated_at
        ) VALUES (
            %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
            %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW(), NOW()
        )
    """

    cancelled_count = 0
    inserted = 0

    for rec in records:
        values = [
            parent_id,
            rec["plant"],
            rec["quotationNo"],
            rec["quotationValue"],
            rec["quotationDate"],
            rec["poNo"],
            rec["initialPoValue"],
            rec["poValue"],
            rec["poDate"],
            rec["ctrNumber"],
            rec["srfReference"],
            rec["srfDate"],
            rec["type"],
            rec["jobType"],
            rec["section"],
            rec["description"],
            rec["requester"],
            rec["dateStart"],
            rec["dateEnd"],
            rec["jobCompleted"],
            rec["tsFromWorker"],
            rec["mcsDocStatus"],
            rec["cwcApproval"],
            rec["srfSubmission"],
            rec["invoiceNo"],
            rec["invoiceDate"],
            rec["scSubmissionDate"],
            rec["invoiceAmount"],
            rec["cost"],
            rec["miscCost"],
            rec["erpDate"],
            rec["paymentStatus"],
            rec["expectedPayment"],
            rec["remark"],
        ]
        cur.execute(insert_sql, values)
        inserted += 1
        if rec["srfSubmission"] == "Cancelled":
            cancelled_count += 1

    conn.commit()
    cur.close()
    print(f"Inserted {inserted} child records ({cancelled_count} cancelled)")


def main():
    print("Loading Excel workbook...")
    wb = openpyxl.load_workbook(EXCEL_PATH, data_only=True)
    ws = wb["Summary"]

    records = []
    for i in range(10, 941):
        row = list(ws.iter_rows(min_row=i, max_row=i, values_only=True))[0]
        # Skip rows with no SRF reference (incomplete/cancelled with minimal data)
        srf_ref = to_str(row[10])
        if not srf_ref and not to_str(row[15]):
            continue
        rec = parse_row(row)
        records.append(rec)

    print(f"Parsed {len(records)} valid rows from Excel")

    conn = psycopg2.connect(DB_URL)
    try:
        parent_id = create_parent_contract(conn, "CTR-00017475")
        insert_child_records(conn, parent_id, records)
        print("Import complete!")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
