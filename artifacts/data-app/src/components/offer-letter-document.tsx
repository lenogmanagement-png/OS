import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import lenogHeader from "@/assets/lenog-header.jpg";
import {
  offerLetterRefNo,
  type OfferLetter,
  type OfferLetterType,
} from "@/lib/offer-letter-api";

/**
 * The fixed-term employment offer letter, Doc No: LENOG-HR-DOC-3.
 *
 * This is a legal document, so the wording below is a verbatim transcription
 * of the two controlled templates and must not be paraphrased, re-ordered or
 * "tidied". Only the eight fields the register stores are substituted in;
 * everything else is the template.
 *
 * The two types differ in exactly one place — the Overtime (OT) cell of the
 * terms table:
 *
 *   Fixed SOR           four multiplier bullets; Shutdown/Turnaround at 12 hours.
 *   Support Service SOR the same bullets prefixed by the clock times at which
 *                       eligibility commences, and Shutdown/Turnaround at 8 hours.
 *
 * Because that cell is much taller on the Support Service letter, the two
 * templates paginate differently (5 sheets against 6). Pagination is
 * therefore explicit here rather than left to the browser: PAGES_FIXED and
 * PAGES_SUPPORT below list what sits on each sheet, mirroring the source
 * documents, which is also what makes the "Page N of M" footer possible —
 * CSS has no page counter Chrome will honour.
 *
 * The one deliberate departure from the source: where a source page breaks in
 * the middle of a paragraph, the whole paragraph moves to the following
 * sheet. Nothing is split mid-sentence.
 */

const HEADER_DOC_NO = "Doc No: LENOG-HR-DOC-3";

/**
 * The fixed half of the Reporting to row. Only the client's name in front of
 * it is stored per letter — this clause is template wording and must not
 * become editable, or the letter stops matching the controlled document.
 */
const REPORTING_TO_SUFFIX = "or as directed by Company's Board of Director";

/**
 * HR letters are signed by the COO, not by the signatory in
 * `document-signatory.ts` — that one signs outgoing commercial documents
 * (quotations, invoices, the CWC). Two different signing authorities, so this
 * is not a duplicate of that constant.
 */
const SIGNATORY = { name: "JASON NG", title: "CHIEF OPERATION OFFICER" };

// ── Formatting ────────────────────────────────────────────────────────────

const money = (v: string | number | null | undefined) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return "";
  return n.toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

function ordinalSuffix(day: number): string {
  if (day % 100 >= 11 && day % 100 <= 13) return "th";
  return ["th", "st", "nd", "rd"][day % 10] ?? "th";
}

/** "23rd July 2026" — the date style used throughout the template. */
function LongDate({ iso }: { iso: string | null | undefined }) {
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00`);
  if (isNaN(d.getTime())) return <>{iso}</>;
  const day = d.getDate();
  return (
    <>
      {day}
      <sup>{ordinalSuffix(day)}</sup>{" "}
      {d.toLocaleDateString("en-GB", { month: "long" })} {d.getFullYear()}
    </>
  );
}

// ── Shared styles ─────────────────────────────────────────────────────────

const LINE = "#000000";

const bodyText: React.CSSProperties = {
  textAlign: "justify",
  margin: "0 0 10px 0",
};

const table: React.CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  tableLayout: "fixed",
};

const cell: React.CSSProperties = {
  border: `1px solid ${LINE}`,
  padding: "1.5px 5px",
  verticalAlign: "top",
};

/**
 * The Working Hours block is one bordered box with no internal rules, but its
 * left and right halves have to stay on the same line as each other — and the
 * right-hand Saturday text wraps to two lines. Stacking `<br>`s inside a
 * single cell would let the two columns drift apart, so it is built as four
 * real table rows with the borders between them suppressed. With
 * `border-collapse: collapse` both sides of each shared edge have to go.
 */
const whTop: React.CSSProperties = { ...cell, borderBottom: "none" };
const whMid: React.CSSProperties = { ...cell, borderTop: "none", borderBottom: "none" };
const whBottom: React.CSSProperties = { ...cell, borderTop: "none" };

// ── Small building blocks ─────────────────────────────────────────────────

function P({
  children,
  style,
}: {
  children: ReactNode;
  style?: React.CSSProperties;
}) {
  return <p style={{ ...bodyText, ...style }}>{children}</p>;
}

/** A numbered clause heading — "1) TERMINATION NOTICE", bold and underlined. */
function ClauseHead({ n, title }: { n: number; title: string }) {
  return (
    <div style={{ display: "flex", gap: 10, margin: "0 0 10px 0" }}>
      <span style={{ fontWeight: 700, minWidth: 22 }}>{n})</span>
      <span style={{ fontWeight: 700, textDecoration: "underline" }}>{title}</span>
    </div>
  );
}

/** Clause body text, indented to sit under the clause title. */
function Body({ children }: { children: ReactNode }) {
  return <div style={{ paddingLeft: 32 }}>{children}</div>;
}

/** A lettered sub-item — "a. Fraud, dishonesty, …" — indented one step more. */
function Item({ children }: { children: ReactNode }) {
  return (
    <p style={{ ...bodyText, marginBottom: 0, paddingLeft: 24 }}>{children}</p>
  );
}

// ── Clause text (verbatim from the controlled template) ───────────────────

const MISCONDUCT_ITEMS = [
  "a. Fraud, dishonesty, theft, misrepresentation or providing false or forged documents or information;",
  "b. Serious misconduct, gross insubordination or wilful neglect of duties;",
  "c. Breach of the Company's or the Client's policies, including health, safety, security and environmental (HSE) requirements;",
  "d. Reporting for work under the influence of alcohol or drugs, or being unfit to perform duties safely;",
  "e. Unauthorised disclosure or misuse of the Company's or the Client's confidential information;",
  "f. Falsification of attendance records, timesheets or other Company or Client records;",
  "g. Absence from work for three (3) consecutive working days without prior approval, lawful excuse, or informing or attempting to inform the Company; or",
  "h. Any other breach of this Agreement, the Company's policies, or conduct constituting misconduct or just cause or excuse for dismissal under the applicable laws of Malaysia.",
];

const MEDICAL_LEAVE_ITEMS = [
  <>
    (a) <b>Fourteen (14) days</b> where the Employee has been employed for less
    than two (2) years;
  </>,
  <>
    (b) <b>Eighteen (18) days</b> where the Employee has been employed for two
    (2) years or more but less than five (5) years;
  </>,
  <>
    (c) <b>Twenty-two (22) days</b> where the Employee has been employed for
    five (5) years or more.
  </>,
];

/**
 * Every fragment a sheet can hold, keyed. Clauses that a source page splits
 * appear as separate keys (`c2head` / `c2items-ac` / …) so the page lists
 * below can place the halves on different sheets.
 */
function fragments(letter: OfferLetter): Record<string, ReactNode> {
  const isFixed = letter.letterType === "fixed_sor";
  return {
    meta: <MetaBlock letter={letter} />,
    table: <TermsTable letter={letter} />,
    deductions: (
      <P>
        Your salary shall be subject to deductions for EPF, SOCSO, and EIS in
        accordance with the applicable statutory rates.
      </P>
    ),

    c1: (
      <>
        <ClauseHead n={1} title="TERMINATION NOTICE" />
        <Body>
          <P>
            Either party may terminate this Agreement before the expiry of the
            Contract Period by giving four (4) weeks' written notice or payment
            in lieu of such notice. Nothing in this Clause 1 shall affect the
            Company's right to terminate the Employee's employment without
            notice or with shorter notice where permitted under Clause 2 of this
            Agreement.
          </P>
        </Body>
      </>
    ),

    c2head: (
      <>
        <ClauseHead n={2} title="TERMINATION FOR CAUSE" />
        <Body>
          <P>
            Notwithstanding Clause 1, where the Employee commits misconduct or
            any act justifying disciplinary action or summary dismissal, the
            Company may take disciplinary action, including termination without
            notice or with twenty-four (24) hours' notice, subject to the
            applicable laws of Malaysia. Misconduct includes, but is not limited
            to:
          </P>
        </Body>
      </>
    ),
    "c2items-ac": (
      <Body>
        {MISCONDUCT_ITEMS.slice(0, 3).map((t) => (
          <Item key={t}>{t}</Item>
        ))}
      </Body>
    ),
    "c2items-dh": (
      <Body>
        {MISCONDUCT_ITEMS.slice(3).map((t) => (
          <Item key={t}>{t}</Item>
        ))}
      </Body>
    ),
    "c2items-all": (
      <Body>
        {MISCONDUCT_ITEMS.map((t) => (
          <Item key={t}>{t}</Item>
        ))}
      </Body>
    ),
    c2tail: (
      <P style={{ marginTop: 10, paddingLeft: 8 }}>
        Repeated misconduct, whether of the same or a different nature may
        constitute just cause or excuse for disciplinary action, up to and
        including termination of employment, subject to the applicable laws of
        Malaysia.
      </P>
    ),

    c3: (
      <>
        <ClauseHead n={3} title="ATTENDANCE & TIMEKEEPING" />
        <Body>
          <P>
            Attendance and punctuality shall be recorded through the Company's
            human resource management system. The Employee shall accurately
            record his/her own attendance by clocking in and out at the
            designated times diligently. Failure to accurately record
            attendance, including late, missed or irregular clocking, may result
            in disciplinary action, up to and including termination of
            employment. The Employee shall not record attendance on behalf of
            another employee or allow another person to record attendance on
            his/her behalf. Such conduct constitutes serious misconduct and may
            result in disciplinary action, up to and including termination of
            employment.
          </P>
        </Body>
      </>
    ),

    c4: (
      <>
        <ClauseHead n={4} title="PUBLIC HOLIDAY (PH)" />
        <Body>
          <P>
            Employees shall be entitled to public holidays in accordance with
            the applicable laws of Malaysia and the Company's holiday schedule
            applicable to the Employee's assigned work location.
          </P>
        </Body>
      </>
    ),

    c5: (
      <>
        <ClauseHead n={5} title="MATERNITY & PATERNITY LEAVE" />
        <Body>
          <P>
            Female employees shall be entitled to{" "}
            <b>ninety-eight (98) consecutive days</b> of maternity leave for
            each confinement, in accordance with the applicable laws of
            Malaysia. Eligibility and entitlement are subject to the applicable
            statutory requirements.
          </P>
          <P>
            Male employees shall be entitled to{" "}
            <b>seven (7) consecutive days</b> of paternity leave for each
            confinement of the Employee's lawful spouse, in accordance with the
            applicable laws of Malaysia. Proof of relationship and childbirth
            (e.g. marriage certificate and birth certificate) shall be provided
            upon the Company's request.
          </P>
          <P>
            Employees should notify the Company, as soon as reasonably
            practicable after becoming aware of the pregnancy, of the expected
            date of confinement and intended maternity or paternity leave period
            to facilitate workforce planning and the arrangement of suitable
            coverage during their absence<b>.</b>
          </P>
        </Body>
      </>
    ),

    c6head: (
      <>
        <ClauseHead n={6} title="MEDICAL LEAVE" />
        <Body>
          <P>
            The Employee shall be entitled to paid medical leave as follows,
            subject to the submission of a valid medical certificate issued by a
            registered medical practitioner:
          </P>
        </Body>
      </>
    ),
    "c6items-a": (
      <Body>
        <Item>{MEDICAL_LEAVE_ITEMS[0]}</Item>
      </Body>
    ),
    "c6items-bc": (
      <Body>
        <Item>{MEDICAL_LEAVE_ITEMS[1]}</Item>
        <Item>{MEDICAL_LEAVE_ITEMS[2]}</Item>
      </Body>
    ),
    "c6items-all": (
      <Body>
        {MEDICAL_LEAVE_ITEMS.map((node, i) => (
          <Item key={i}>{node}</Item>
        ))}
      </Body>
    ),
    c6tail: (
      <Body>
        <P style={{ marginTop: 10 }}>
          Where hospitalisation is certified by a registered medical
          practitioner, the Employee shall be entitled to hospitalisation leave
          in accordance with the applicable laws of Malaysia.
        </P>
      </Body>
    ),

    c7head: <ClauseHead n={7} title="WORKING DAY / HOURS / SHIFT WORK" />,
    c7body: (
      <Body>
        <P>
          The Employee shall work the days, hours and shifts determined by the
          Company from time to time in accordance with operational or Client
          requirements. Where the Employee is required to be on standby, the
          Employee must remain at the Client's premises unless otherwise
          approved by the Company. Unauthorised absence during standby may
          result in disciplinary action, up to and including termination of
          employment. The Company may require the Employee to work rotational
          shifts, extended hours, night shifts, weekends or public holidays,
          subject to the applicable laws of Malaysia.
        </P>
      </Body>
    ),

    c8: (
      <>
        <ClauseHead
          n={8}
          title="COMPANY PROPERTY & PERSONAL PROTECTIVE EQUIPMENT (PPE)"
        />
        <Body>
          <P>
            The Company may provide the Employee with equipment, accommodation,
            vehicles, PPE or other property ("Company Property") for the
            performance of his/her duties. The Employee shall use such property
            with reasonable care, only for authorised work purposes, and shall
            not misuse, damage or modify it without the Company's approval.
          </P>
          <P>
            All Company Property must be returned within three (3) working days
            upon the expiry or termination of this Agreement. If any Company
            Property is not returned, or is returned damaged (excluding fair
            wear and tear), the Employee shall be liable for the reasonable cost
            of repair, replacement, cleaning or any loss directly resulting from
            such failure or damage.
          </P>
          <P>
            To the extent permitted by the applicable laws of Malaysia, the
            Company may deduct such amount from any sums payable to the
            Employee. If the deduction is insufficient or not permitted by law,
            the Employee shall remain liable for the outstanding amount.
          </P>
        </Body>
      </>
    ),

    c9: (
      <>
        <ClauseHead n={9} title="HEALTH, SAFETY & ENVIRONMENT (HSE) COMPLIANCE" />
        <Body>
          <P>
            The Employee shall comply with all health, safety, security and
            environmental (HSE) requirements of the Company and its Clients. Any
            breach may result in disciplinary action, up to and including
            termination of employment. Where required by the Company or its
            Clients, the Employee shall undergo drug and alcohol testing.
            Refusal to comply, tampering with the test or testing positive may
            result in disciplinary action, up to and including termination of
            employment.
          </P>
        </Body>
      </>
    ),

    c10: (
      <>
        <ClauseHead
          n={10}
          title="NON-DISCLOSURE OF CONFIDENTIAL INFORMATION AND TRADE SECRETS"
        />
        <Body>
          <P>
            The Employee shall not, during or after employment, disclose, use or
            permit the unauthorised use of any confidential or proprietary
            information relating to the Company, its Clients or affiliates,
            except as required for the proper performance of his/her duties as
            an employee under this Agreement or with the Company's prior written
            consent. This obligation survives the termination of employment but
            does not apply to information that is publicly available (other than
            through the Employee's breach), lawfully obtained from a third
            party, or required to be disclosed by law. Upon termination of
            employment, the Employee shall immediately return all documents,
            records, devices and other materials containing confidential
            information. Any breach of this Clause may result in disciplinary
            action, up to and including termination of employment.
          </P>
        </Body>
      </>
    ),

    c11head: (
      <>
        <ClauseHead n={11} title="CONFLICT OF INTEREST" />
        <Body>
          <P>
            The Employee shall avoid any actual, potential or perceived conflict
            of interest with the Company's business or the Employee's duties.
            Without the Company's prior written consent, the Employee shall not
            engage in any business, employment or other activity, whether paid
            or unpaid, that competes with the Company or interferes with the
            proper performance of the Employee's duties.
          </P>
        </Body>
      </>
    ),
    c11tail: (
      <Body>
        <P>
          This restriction does not apply to passive investments in publicly
          listed companies, provided the Employee does not hold more than five
          percent (5%) of the issued shares or exercise any controlling
          interest. The Employee shall promptly disclose any actual, potential
          or perceived conflict of interest to the Company and comply with any
          reasonable directions issued by the Company to manage or resolve such
          conflict. Failure to comply with this Clause may constitute serious
          misconduct and may result in disciplinary action, up to and including
          termination of employment.
        </P>
      </Body>
    ),

    c12head: <ClauseHead n={12} title="TIMESHEET SUBMISSION" />,
    c12body: (
      <Body>
        <P>
          The Employee shall submit complete and accurate monthly timesheets
          through the Company's designated channel by such other date as the
          Company may specify. Late or incomplete submissions may delay salary
          or overtime payments and may result in disciplinary action if
          repeated. Any falsification of timesheets constitutes serious
          misconduct and may result in disciplinary action, up to and including
          termination of employment.
        </P>
      </Body>
    ),

    c13: (
      <>
        <ClauseHead n={13} title="OVERTIME" />
        <Body>
          <P>
            The Company reserves the right to require the Employee to perform
            overtime where reasonably required for operational or Client
            requirements. Any overtime work performed by the Employee must be
            pre-approved in writing by the Client's authorised representative
            (or such other person authorised by the Company) through the
            prescribed Overtime (OT) Request Form prior to the commencement of
            the overtime work.
          </P>
          <P>
            The Company shall not be obliged to recognise or pay any overtime
            claim unless it is supported by a duly completed and approved OT
            Request Form or such other documentary evidence as may be required
            by the Company. The Employee acknowledges that overtime performed
            without the prior written approval of the Company or the Client's
            authorised representative shall be deemed unauthorised and shall not
            be eligible for payment.
          </P>
        </Body>
      </>
    ),

    c14: (
      <>
        <ClauseHead n={14} title="LEAVE APPLICATION PROCEDURE" />
        <Body>
          <P>
            All leave applications (other than emergency or medical leave) must
            be submitted through the Company's designated channel and approved
            by the Employee's Direct Superior at least five (5) working days
            before the intended leave date. In the event of an emergency or
            unforeseen circumstances, the Employee shall notify the Company as
            soon as reasonably practicable and submit any required supporting
            documents within three (3) working days, where applicable.
            Unauthorized absence or leave taken without approval may constitute
            misconduct and may result in disciplinary action, up to and
            including termination of employment.
          </P>
        </Body>
      </>
    ),

    c15: (
      <>
        <ClauseHead n={15} title="CLIENT-DIRECTED REMOVAL" />
        <Body>
          <P>
            The Employee acknowledges that the Company may be required to remove
            the Employee from a Client's assignment at the Client's request,
            including for operational reasons, misconduct, poor performance,
            safety or security concerns, breach of the Client's rules or
            policies, or conduct that adversely affects the Company's
            relationship with the Client. Such removal shall not, by itself,
            constitute termination of employment.
          </P>
          <P>
            Where the Employee is removed from a Client's assignment due to the
            Employee's conduct, misconduct, breach of this Agreement or the
            Client's rules or policies, the Company may investigate the matter
            and, where appropriate, take disciplinary action, up to and
            including termination of employment, in accordance with this
            Agreement and the applicable laws of Malaysia.
          </P>
        </Body>
      </>
    ),

    c16: (
      <>
        <ClauseHead n={16} title="LANGUAGE AND COMPETENCY REQUIREMENTS" />
        <Body>
          <P>
            The Employee shall maintain all qualifications, licences,
            certifications, language proficiency and training required for the
            assigned role or Client assignment.
          </P>
          <P>
            The Employee shall immediately notify the Company of any expiry,
            suspension, revocation or inability to maintain any such
            qualification, licence, certification or training. Failure to
            maintain the qualifications, licences, certifications or training
            required for the assigned role may result in the Employee being
            removed from the relevant assignment, or subject to such
            disciplinary or other action as the Company considers appropriate in
            accordance with this Agreement and the applicable laws of Malaysia.
          </P>
        </Body>
      </>
    ),

    c17: (
      <>
        <ClauseHead n={17} title="COOPERATION WITH REPORTING AND DOCUMENTATION" />
        <Body>
          <P>
            The Employee shall promptly provide all information and supporting
            documents reasonably required by the Company in connection with the
            Employee's employment or Client assignment and shall ensure that
            such information is true, complete and accurate. Failure to do so
            may delay the processing of claims or payments and may result in
            disciplinary action where appropriate.
          </P>
        </Body>
      </>
    ),

    c18: (
      <>
        <ClauseHead n={18} title="OTHER TERMS AND CONDITIONS" />
        <Body>
          <P>
            The Employee shall comply with all lawful and reasonable
            instructions issued by the Company, its authorised representatives,
            or the Client (where applicable) in relation to the Employee's
            duties.
          </P>
          <P>
            Your employment shall be governed by the terms and conditions set
            forth in this agreement and, where applicable, by the Company's
            policies, procedures, rules, and regulations as may be implemented,
            amended, or updated by the Company from time to time at its sole
            discretion.
          </P>
          <P>
            In the event of any inconsistency between this agreement and the
            Company's policies, the terms in this agreement shall prevail to the
            extent of such inconsistency, unless otherwise stated.
          </P>
          <P>
            Kindly signify your acceptance or otherwise of this Offer of
            Employment by completing the{" "}
            <b>"Acknowledgement of Employment Letter"</b> portion on the
            duplicate copy of this letter and return the duplicate copy, duly
            completed and signed, to the undersigned immediately. This agreement
            shall there by constitute your contract of service with the Company.
            Please take note that this offer will be valid only for 2 weeks from
            the date of this letter. If we do not hear from you within this
            period, this offer will be deemed to be cancelled and we are not
            obliged to hold the position open for you.
          </P>
          <P>
            We take this opportunity to welcome you and trust that your company
            with us will be mutually beneficial and long-lasting. We look
            forward to a productive and rewarding working relationship and trust
            that your tenure with the Company will be both mutually beneficial
            and enduring.
          </P>
          <P>
            As part of our team, we believe you will uphold our core values,
            embrace our culture of excellence, and help drive our mission
            forward.
          </P>
          <P>
            Once again, welcome aboard, and we wish you every success in your
            new role.
          </P>
          <P>Thank you.</P>
        </Body>
      </>
    ),

    signature: <SignatureBlock />,
    acknowledgement: <Acknowledgement withSeparator={isFixed} />,
  };
}

// ── Page 1 blocks ─────────────────────────────────────────────────────────

function MetaBlock({ letter }: { letter: OfferLetter }) {
  return (
    <>
      <p
        style={{
          textAlign: "right",
          fontWeight: 700,
          textDecoration: "underline",
          margin: "0 0 14px 0",
        }}
      >
        PRIVATE &amp; CONFIDENTIAL
      </p>
      <p style={{ margin: 0 }}>Our Ref : {offerLetterRefNo(letter)}</p>
      <p style={{ margin: "0 0 18px 0" }}>
        Date&nbsp;&nbsp;&nbsp; : <LongDate iso={letter.letterDate} />
      </p>
      <p
        style={{
          fontWeight: 700,
          textDecoration: "underline",
          margin: "0 0 14px 0",
        }}
      >
        FIXED TERM EMPLOYMENT OFFER LETTER
      </p>
      <P>
        We refer to your application for fixed employment term and the
        subsequent interview with us. We are now pleased to offer you employment
        with the Company, and the specific terms of your employment are set out
        in the table below: -
      </P>
    </>
  );
}

/** The Overtime (OT) cell — the only place the two letter types differ. */
function OvertimeCell({ type }: { type: OfferLetterType }) {
  const shutdownHours = type === "fixed_sor" ? "12" : "8";
  return (
    <>
      {type === "support_service_sor" && (
        <>
          <div>Overtime eligibility shall commence:</div>
          <div>&nbsp;</div>
          <div>After 4:30 p.m. (Monday to Thursday);</div>
          <div>After 5:00 p.m. (Friday);</div>
          <div>After 2:30 p.m. (Saturday); and</div>
          <div style={{ textAlign: "justify" }}>
            For work performed on Sundays and gazetted Public Holidays in
            Malaysia.
          </div>
          <div>&nbsp;</div>
        </>
      )}
      <div style={{ textAlign: "justify" }}>
        - (1.5x) the basic hourly rate for hours worked in excess of 8 hours on
        Normal Working Days during On-Site Maintenance Operations.
      </div>
      <div style={{ textAlign: "justify" }}>
        - (1.5x) the basic hourly rate for hours worked in excess of 6 hours on
        Saturdays during On-Site Maintenance Operations.
      </div>
      <div style={{ textAlign: "justify" }}>
        - (1.5x) the basic hourly rate for hours worked in excess of{" "}
        {shutdownHours} hours during Shutdown or Turnaround activities.
      </div>
      <div style={{ textAlign: "justify" }}>
        - (2.0x) the basic hourly rate for any hours worked on Sundays and
        gazetted Public Holidays, subject to Company approval and operational
        requirement.
      </div>
    </>
  );
}

function TermsTable({ letter }: { letter: OfferLetter }) {
  const isFixed = letter.letterType === "fixed_sor";
  const row = (label: string, value: ReactNode) => (
    <tr key={label}>
      <td style={cell}>{label}</td>
      <td style={cell}>{value}</td>
    </tr>
  );

  return (
    <table style={{ ...table, margin: "0 0 10px 0" }}>
      <colgroup>
        <col style={{ width: "38%" }} />
        <col style={{ width: "62%" }} />
      </colgroup>
      <tbody>
        {row("Employee Name", letter.employeeName)}
        {row("NRIC", letter.nric)}
        {row("Address", letter.address)}
        {row("Position", letter.position)}
        {/* The Fixed SOR template spells the unit out in the cell
            ("RM___/month"); the Support Service one does not. */}
        {row(
          "Monthly Salary",
          isFixed
            ? `RM ${money(letter.monthlySalary)}/month`
            : `RM ${money(letter.monthlySalary)}`,
        )}
        {row("Overtime (OT)", <OvertimeCell type={letter.letterType} />)}
        {row("Employment Start Date", <LongDate iso={letter.employmentStartDate} />)}
        {row("Employment End Date", <LongDate iso={letter.employmentEndDate} />)}
        {row("Place of Work", letter.placeOfWork)}
        {row(
          "Reporting to",
          <span style={{ textAlign: "justify", display: "block" }}>
            {letter.reportingTo} {REPORTING_TO_SUFFIX}
          </span>,
        )}
        {row(
          "Duties & Responsibilities",
          "As per Petronas Chemicals Methanol Labuan Sdn Bhd requirement",
        )}
        {row(
          "Annual Leave Entitlement Based on Contract Period",
          <span style={{ textAlign: "justify", display: "block" }}>
            {" "}
            days. The Employee shall ensure that all accrued annual leave is
            utilised before the expiry or termination of this Agreement. The
            Company reserves the right to require the Employee to utilise any
            accrued but unutilised annual leave during the notice period or
            prior to the expiry or termination of this Agreement.
          </span>,
        )}
        {/* Working Hours — one bordered block, four aligned rows. */}
        <tr>
          <td style={whTop}>Working Hours</td>
          <td style={whTop}></td>
        </tr>
        <tr>
          <td style={whMid}>Monday – Friday</td>
          <td style={whMid}>7.30 am to 4.30 pm (inclusive of scheduled breaks)</td>
        </tr>
        <tr>
          <td style={whMid}>Saturday</td>
          <td style={{ ...whMid, textAlign: "justify" }}>
            As may be required by the Company or the Client, subject to
            operational requirements and the applicable laws of Malaysia.
          </td>
        </tr>
        <tr>
          <td style={whBottom}>Rest Day</td>
          <td style={whBottom}>Sunday</td>
        </tr>
      </tbody>
    </table>
  );
}

// ── Closing blocks ────────────────────────────────────────────────────────

function SignatureBlock() {
  return (
    <div style={{ paddingLeft: 32 }}>
      <p style={{ margin: 0 }}>Yours faithfully</p>
      <p style={{ margin: 0 }}>for and on behalf of</p>
      <p style={{ margin: 0, fontWeight: 700 }}>LENOG SDN BHD</p>
      {/* Signed by hand on the printed copy, as on the template. */}
      <div style={{ height: 52 }} />
      <p style={{ margin: 0 }}>…………………………………</p>
      <p style={{ margin: 0, fontWeight: 700 }}>{SIGNATORY.name}</p>
      <p style={{ margin: 0, fontWeight: 700 }}>{SIGNATORY.title}</p>
    </div>
  );
}

function Acknowledgement({ withSeparator }: { withSeparator: boolean }) {
  return (
    <div>
      {/* The Fixed SOR letter runs the acknowledgement on from the signature
          under a dotted rule; the Support Service one gives it its own
          sheet, where the rule would have nothing to divide. */}
      {withSeparator && (
        <p
          style={{
            margin: "16px 0",
            overflow: "hidden",
            whiteSpace: "nowrap",
            letterSpacing: 1,
          }}
        >
          ...........................................................................................................................................................................
        </p>
      )}
      <p
        style={{
          textAlign: "center",
          fontWeight: 700,
          textDecoration: "underline",
          margin: "0 0 14px 0",
        }}
      >
        ACKNOWLEDGEMENT OF EMPLOYMENT OFFER LETTER
      </p>
      <P>
        I, ______________________________________________ (NRIC No.:
        ____________________________), hereby acknowledge receipt of this
        Fixed-Term Employment Offer Letter and confirm that I have read,
        understood, and accepted the terms and conditions set out herein. I
        further confirm my acceptance of the offer of employment on the terms
        and conditions contained in this Offer Letter.
      </P>
      <p style={{ margin: 0 }}>Signed by,</p>
      <div style={{ height: 34 }} />
      <p style={{ margin: "0 0 10px 0", borderTop: `1px solid ${LINE}`, width: 220 }} />
      <p style={{ margin: 0 }}>Name: ………………………………………</p>
      <p style={{ margin: 0 }}>Date: ……………………………………….</p>
    </div>
  );
}

// ── Pagination ────────────────────────────────────────────────────────────

/**
 * What sits on each sheet, mirroring the controlled templates. The Support
 * Service letter's taller Overtime cell is what pushes it to six sheets.
 */
const PAGES_FIXED: string[][] = [
  ["meta", "table", "deductions", "c1", "c2head", "c2items-ac"],
  ["c2items-dh", "c2tail", "c3", "c4", "c5", "c6head", "c6items-all", "c6tail", "c7head"],
  ["c7body", "c8", "c9", "c10", "c11head", "c11tail", "c12head"],
  ["c12body", "c13", "c14", "c15", "c16", "c17"],
  ["c18", "signature", "acknowledgement"],
];

const PAGES_SUPPORT: string[][] = [
  ["meta", "table", "deductions", "c1"],
  ["c2head", "c2items-all", "c2tail", "c3", "c4", "c5", "c6head", "c6items-a"],
  ["c6items-bc", "c6tail", "c7head", "c7body", "c8", "c9", "c10", "c11head"],
  ["c11tail", "c12head", "c12body", "c13", "c14", "c15"],
  ["c16", "c17", "c18", "signature"],
  ["acknowledgement"],
];

// ── The document ──────────────────────────────────────────────────────────

/**
 * One A4 sheet: letterhead, content, "Page N of M".
 *
 * The sheet is a hard A4 box and its content is zoomed down to fit when it
 * would otherwise spill onto a second physical page. Without that, the
 * document's pagination depends on which font the printing machine happens to
 * have: the template is set in Calibri, and a machine substituting a wider
 * face (any Linux box, a Mac without Office) reflows every paragraph and
 * turns five sheets into eight. Fitting each sheet keeps the page composition
 * — and therefore the page numbers — true everywhere, at the cost of a few
 * percent of type size on a crowded sheet.
 *
 * `zoom` rather than `transform: scale()` because zoom re-lays the text out
 * at the smaller size, so it still fills the sheet's width; a transform would
 * leave a gutter down the right-hand side.
 *
 * Measured exactly once, guarded on `zoom === 1`: zooming changes the height
 * that would be measured next time round, so re-measuring oscillates and
 * never settles. Only ever shrinks — a short sheet keeps its type size and
 * simply ends early, as the last page of the letter does.
 */
function Sheet({
  children,
  pageNo,
  pageCount,
  isLast,
}: {
  children: ReactNode;
  pageNo: number;
  pageCount: number;
  isLast: boolean;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  useLayoutEffect(() => {
    if (zoom !== 1) return;
    const box = boxRef.current;
    const content = contentRef.current;
    if (!box || !content) return;
    const available = box.clientHeight;
    const needed = content.scrollHeight;
    if (!available || !needed || needed <= available) return;
    // The 0.98 is slack, not decoration: scrollHeight is rounded to whole
    // pixels and drops a trailing margin, so fitting to the exact ratio
    // leaves the last line or two sitting on top of the page footer.
    // Floored at 0.6 so a pathological input shrinks the type rather than
    // running off the sheet, but never to something unreadable.
    setZoom(Math.max((available / needed) * 0.98, 0.6));
  }, [zoom]);

  return (
    <div
      className="offer-letter-sheet"
      style={{
        width: "210mm",
        height: "296mm",
        boxSizing: "border-box",
        padding: "10mm 18mm 8mm",
        background: "#ffffff",
        color: "#000000",
        display: "flex",
        flexDirection: "column",
        margin: "0 auto",
        // Deliberately NOT `overflow: hidden`. If the fit above ever fails,
        // the letter must spill visibly onto another sheet rather than have
        // clauses silently clipped out of a legal document.
        breakAfter: isLast ? "auto" : "page",
        pageBreakAfter: isLast ? "auto" : "always",
      }}
    >
      <div>
        {/* The intrinsic ratio of lenog-header.jpg (1919 × 313), declared so
            the header reserves its height before the image has loaded. With
            `height: auto` the band measures zero until then, and the fit
            below runs against a sheet that is one header taller than the
            real one — which is how the signature block ended up under the
            page footer. */}
        <img
          src={lenogHeader}
          alt="Lenog"
          style={{
            width: "100%",
            aspectRatio: "1919 / 313",
            height: "auto",
            display: "block",
          }}
        />
        <div style={{ textAlign: "right", fontSize: "8pt", marginBottom: 12 }}>
          {HEADER_DOC_NO}
        </div>
      </div>
      {/* The flex child is the box being fitted into; the inner div is what
          zooms, so the measured `available` stays the true remaining height. */}
      <div ref={boxRef} style={{ flex: 1, minHeight: 0 }}>
        <div ref={contentRef} style={{ zoom }}>
          {children}
        </div>
      </div>
      <div style={{ textAlign: "center", fontSize: "9pt", paddingTop: 6 }}>
        Page {pageNo} of {pageCount}
      </div>
    </div>
  );
}

export function OfferLetterDocument({ letter }: { letter: OfferLetter }) {
  const parts = fragments(letter);
  const pages =
    letter.letterType === "fixed_sor" ? PAGES_FIXED : PAGES_SUPPORT;

  return (
    <div
      style={{
        // Calibri is what the controlled template is set in; Carlito is its
        // metric-compatible clone, so a Linux box renders the same line
        // breaks rather than reflowing the whole letter.
        fontFamily: 'Calibri, Carlito, "Segoe UI", Arial, sans-serif',
        fontSize: "11pt",
        lineHeight: 1.24,
        color: "#000000",
      }}
    >
      {pages.map((keys, i) => (
        <Sheet
          key={`${letter.id}-${letter.letterType}-${i}`}
          pageNo={i + 1}
          pageCount={pages.length}
          isLast={i === pages.length - 1}
        >
          {keys.map((k) => (
            <div key={k}>{parts[k]}</div>
          ))}
        </Sheet>
      ))}
    </div>
  );
}
