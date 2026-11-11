import { type ReactNode } from "react";
import {
  contractorRates,
  type OfferLetter,
} from "@/lib/offer-letter-api";
import {
  Sheet,
  LongDate,
  money,
  P,
  LINE,
  bodyText,
  cell,
  table,
  documentFont,
} from "./print-sheet";

/**
 * The Independent Contractor Contract, Doc No: LENOG-HR-DOC-4.
 *
 * A legal document drafted by the company's solicitors, so the wording below
 * is a verbatim transcription of the controlled template and must not be
 * paraphrased, re-ordered or "tidied" — including the places where the source
 * is itself irregular: the clause numbering jumps from the table straight to
 * "2.1 Payment", clause 7 ends without a full stop, and clause 14 has a
 * second "(a)" for the surviving-obligations paragraph. Those are the
 * document; correcting them here would mean the printed contract no longer
 * matches the copy that was approved.
 *
 * Only the register's fields are substituted in: the particulars at the top
 * and the rate rows.
 *
 * Pagination mirrors the source's ten sheets (see PAGES) rather than being
 * left to the browser, which is also what makes the "Page N of M" footer
 * possible. The one deliberate departure, the same one the employment letters
 * make: where a source page breaks in the middle of a paragraph, the whole
 * paragraph moves to the following sheet. Nothing is split mid-sentence.
 */

const HEADER_DOC_NO = "Doc No: LENOG-HR-DOC-4";

/**
 * The fixed half of the Reporting Authority row — only the client's name in
 * front of it is stored. Note "Directors" plural: LENOG-HR-DOC-3 says
 * "Director" singular in the equivalent row, and each document keeps its own
 * wording.
 */
const REPORTING_AUTHORITY_SUFFIX =
  "or as directed by Company’s Board of Directors";

/**
 * The Shift Settings row applies only to a Shutdown/Turnaround engagement; a
 * Maintenance-period contract prints the template's "NA", as the source does.
 */
const SHUTDOWN_SHIFT_SETTINGS = "12 hours normal per shift";

/** Printed on the execution page exactly as the controlled template has it. */
const SIGNATORY = {
  name: "Jason Ng Yang-Zhi",
  nric: "930124-14-5027",
  designation: "Chief Operation Officer",
  company: "Lenog Sdn Bhd",
  companyNo: "1491371-A",
};

// ── Small building blocks ─────────────────────────────────────────────────

/** A clause heading — "3. Term and Termination.", bold, flush left. */
function Head({ children }: { children: ReactNode }) {
  return (
    <p style={{ fontWeight: 700, margin: "0 0 6px 0" }}>{children}</p>
  );
}

/**
 * A lettered sub-clause. The label hangs to the left of the text, which is
 * how the source sets them — a plain text indent would let the second line
 * run back under the "(a)".
 */
function Sub({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", gap: 6, paddingLeft: 26, margin: "0 0 10px 0" }}>
      <span style={{ minWidth: 22 }}>{label}</span>
      <div style={{ flex: 1, textAlign: "justify" }}>{children}</div>
    </div>
  );
}

/** A roman sub-item, one step deeper than a lettered one. */
function Roman({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", gap: 6, paddingLeft: 62, margin: "0 0 10px 0" }}>
      <span style={{ minWidth: 34 }}>{label}</span>
      <div style={{ flex: 1, textAlign: "justify" }}>{children}</div>
    </div>
  );
}

/** Body text sitting inside a lettered sub-clause, below its first paragraph. */
function SubBody({ children }: { children: ReactNode }) {
  return (
    <p style={{ ...bodyText, paddingLeft: 54 }}>{children}</p>
  );
}

// ── Page 1 blocks ─────────────────────────────────────────────────────────

function MetaBlock() {
  return (
    <>
      {/* HR completes these fields manually on the printed contract. */}
      <div
        style={{
          fontFamily: '"Times New Roman", Times, "Liberation Serif", serif',
          paddingLeft: 5,
          marginBottom: 26,
        }}
      >
        <p style={{ margin: 0 }}>
          <span style={{ display: "inline-block", width: "36pt" }}>Our Ref</span> :
        </p>
        <p style={{ margin: 0 }}>
          <span style={{ display: "inline-block", width: "36pt" }}>Date</span> :
        </p>
      </div>
      <p
        style={{
          textAlign: "center",
          fontWeight: 700,
          margin: "0 0 6px 0",
        }}
      >
        INDEPENDENT CONTRACTOR CONTRACT
      </p>
      {/* The rule under the title is part of the template, not a divider we
          added — it is what separates the heading from the recitals. */}
      <div style={{ borderTop: `5px double ${LINE}`, margin: "0 0 16px 0" }} />
      <P>
        This Independent Contractor Contract is made on the effective date
        stated in the table below, by and between{" "}
        <b>
          Lenog Sdn Bhd located at Lot 4, Pejabat Tapak Lot 205221521, Kg Batu
          Arang 1, Jln Batu Arang, 87000 Labuan
        </b>{" "}
        (&#8220;Company&#8221;) and <b>the Independent Contractor</b>, whose
        details, including scope of services, payment terms and duration, are
        set out in the table below. The Company and the Independent Contractor
        are each referred to individually as a "Party" and collectively as the
        "Parties&#8221;.
      </P>
    </>
  );
}

/**
 * The two rate blocks are exclusive: the one this contract is not priced
 * under prints "NA" across all four of its rows, which is how the source
 * template shows an inapplicable period. Only the normal rate is stored — the
 * other three are multiples of it, so the row values can never disagree with
 * the multipliers the company applies.
 */
function rateRows(letter: OfferLetter, period: "maintenance" | "shutdown") {
  if (letter.ratePeriod !== period) {
    return { normal: "NA", overtime: "NA", sunday: "NA", publicHoliday: "NA" };
  }
  const rates = contractorRates(letter);
  if (!rates) {
    // No rate entered yet — the template's own placeholder, so a letter
    // printed from an incomplete row still reads as the blank contract.
    return {
      normal: "RM/hour",
      overtime: "RM/hour",
      sunday: "RM/hour",
      publicHoliday: "RM/hour",
    };
  }
  const per = (n: number) => `RM ${money(n)}/hour`;
  return {
    normal: per(rates.normal),
    overtime: per(rates.overtime),
    sunday: per(rates.sunday),
    publicHoliday: per(rates.publicHoliday),
  };
}

const MAINTENANCE_LABELS = {
  normal:
    "(i) Services performed between 07:30 until 16.30 during Monday to Friday and between 07:30 until 14:30 during Saturday",
  overtime:
    "(ii) Services performed between 16:31 until 07:29 during Monday to Friday and between 14:31 until 11:59 during Saturday (Overtime)",
  sunday: "(iii) Services performed during Sunday",
  publicHoliday:
    "(iv) Services performed during National and/or Labuan Public Holidays",
};

const SHUTDOWN_LABELS = {
  normal:
    "(i) Services performed between 07:30 until 19:30 or between 19:30 until 07:30",
  overtime:
    "(ii) Services performed each and every hour after exceeding 12 hours per day (Overtime)",
  sunday: "(iii) Services performed during Sunday",
  publicHoliday:
    "(iv) Services performed during National and/or Labuan Public Holidays",
};

/** A `<tr>` of the particulars table. */
function Row({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <tr>
      <td style={cell}>{label}</td>
      <td style={cell}>{value}</td>
    </tr>
  );
}

/** A bold section row — "Rate per hour during Maintenance Period". */
function SectionRow({ label }: { label: string }) {
  return (
    <tr>
      <td style={{ ...cell, fontWeight: 700 }}>{label}</td>
      <td style={cell}></td>
    </tr>
  );
}

function TableFrame({ children }: { children: ReactNode }) {
  return (
    <table style={{ ...table, margin: "0 0 10px 0" }}>
      <colgroup>
        <col style={{ width: "47%" }} />
        <col style={{ width: "53%" }} />
      </colgroup>
      <tbody>{children}</tbody>
    </table>
  );
}

/**
 * The particulars table runs across the first two sheets in the source, so it
 * is printed as two tables — one per sheet — rather than one table the
 * browser would break where it liked.
 */
function TableTop({ letter }: { letter: OfferLetter }) {
  const mtce = rateRows(letter, "maintenance");
  const shutdown = rateRows(letter, "shutdown");
  return (
    <TableFrame>
      <Row label="Effective Date" value={<LongDate iso={letter.effectiveDate} />} />
      <Row
        label={
          <>Independent Contractor&#8217;s Name (&#8220;Independent Contractor&#8221;)</>
        }
        value={letter.employeeName}
      />
      <Row label="NRIC" value={letter.nric} />
      <Row
        label="Address"
        value={<span style={{ whiteSpace: "pre-line" }}>{letter.address}</span>}
      />
      <Row
        label="Start Date"
        value={<LongDate iso={letter.employmentStartDate} />}
      />
      <Row label="End Date" value={<LongDate iso={letter.employmentEndDate} />} />
      <Row
        label={<>Services to be provided (&#8220;Services&#8221;)</>}
        value={
          <span style={{ whiteSpace: "pre-line" }}>{letter.servicesProvided}</span>
        }
      />
      <Row
        label="Reporting Authority"
        value={
          <span style={{ textAlign: "justify", display: "block" }}>
            {letter.reportingTo} {REPORTING_AUTHORITY_SUFFIX}
          </span>
        }
      />
      <SectionRow label="Rate per hour during Maintenance Period" />
      <Row label={MAINTENANCE_LABELS.normal} value={mtce.normal} />
      <Row label={MAINTENANCE_LABELS.overtime} value={mtce.overtime} />
      <Row label={MAINTENANCE_LABELS.sunday} value={mtce.sunday} />
      <Row label={MAINTENANCE_LABELS.publicHoliday} value={mtce.publicHoliday} />
      <SectionRow label="Rate per hour during Shutdown/Turnaround Period" />
      <Row label={SHUTDOWN_LABELS.normal} value={shutdown.normal} />
    </TableFrame>
  );
}

function TableBottom({ letter }: { letter: OfferLetter }) {
  const shutdown = rateRows(letter, "shutdown");
  return (
    <TableFrame>
      <Row label={SHUTDOWN_LABELS.overtime} value={shutdown.overtime} />
      <Row label={SHUTDOWN_LABELS.sunday} value={shutdown.sunday} />
      <Row label={SHUTDOWN_LABELS.publicHoliday} value={shutdown.publicHoliday} />
      <SectionRow label="Other Terms and Conditions" />
      <Row
        label="Shutdown/Turnaround Shift Settings"
        value={letter.ratePeriod === "shutdown" ? SHUTDOWN_SHIFT_SETTINGS : "NA"}
      />
      <Row label="1 hour per day paid Lunch Break provision" value="Excluded" />
    </TableFrame>
  );
}

// ── Execution page ────────────────────────────────────────────────────────

function SignatureBlock({ letter }: { letter: OfferLetter }) {
  const heading: React.CSSProperties = {
    fontWeight: 700,
    fontStyle: "italic",
    margin: "0 0 90px 0",
  };
  const rule: React.CSSProperties = {
    borderTop: `1px solid ${LINE}`,
    margin: "0 0 4px 0",
  };
  const line: React.CSSProperties = { margin: 0 };

  return (
    <table style={{ ...table, marginTop: 24 }}>
      <colgroup>
        <col style={{ width: "50%" }} />
        <col style={{ width: "50%" }} />
      </colgroup>
      <tbody>
        <tr>
          <td style={{ verticalAlign: "top", paddingRight: 24 }}>
            <p style={heading}>COMPANY</p>
            <div style={rule} />
            <p style={line}>Name: {SIGNATORY.name}</p>
            <p style={line}>NRIC No. / Passport No.: {SIGNATORY.nric}</p>
            <p style={line}>Designation: {SIGNATORY.designation}</p>
            <p style={line}>For and on behalf of: {SIGNATORY.company}</p>
            <p style={line}>Company No.: {SIGNATORY.companyNo}</p>
            <p style={line}>Date:</p>
          </td>
          <td style={{ verticalAlign: "top", paddingLeft: 24 }}>
            <p style={heading}>INDEPENDENT CONTRACTOR</p>
            <div style={rule} />
            {/* Name and NRIC are the register's own record of who is
                signing, so they are printed rather than left blank; the date
                is the contractor's to write on signing. */}
            <p style={line}>Name: {letter.employeeName}</p>
            <p style={line}>NRIC No. / Passport No.: {letter.nric}</p>
            <p style={line}>Date:</p>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

// ── Clause text (verbatim from the controlled template) ───────────────────

function fragments(letter: OfferLetter): Record<string, ReactNode> {
  return {
    meta: <MetaBlock />,
    tableTop: <TableTop letter={letter} />,
    tableBottom: <TableBottom letter={letter} />,

    c2_1: (
      <>
        <Head>2.1 Payment.</Head>
        <P>
          In consideration of Independent Contractor&#8217;s performance of the
          Services, the Company will be invoiced based on the rate set out in
          the table above upon completion of the Services. The payment shall be
          paid within 14 working days upon receipt of the undisputed invoice.
        </P>
      </>
    ),

    c3: (
      <>
        <Head>3. Term and Termination.</Head>
        <P>
          The term of this Agreement shall begin on Start Date and continue
          until End Date as set out in the table above, unless terminated
          earlier as set forth in this Agreement. The Company may extend the End
          Date of this Agreement by informing the Independent Contractor, in
          which case the same terms and conditions of this Agreement shall
          continue to apply during the extended period. During the Term of this
          Agreement (including any extension), the Independent Contractor shall
          not enter into any agreement with any person and/or entity and/or
          organization to provide his service.
        </P>
      </>
    ),

    c4: (
      <>
        <Head>4. Commitment to Start Date.</Head>
        <P>
          Notwithstanding the agreed Start Date as set out above, the
          Independent Contractor agrees to provide Services earlier if requested
          by the Company. The Independent Contractor&#8217;s failure to comply
          with such a request may be considered a material breach if it causes
          delays or costs to the Company&#8217;s operations entitling the
          Company to seek appropriate remedies, including but not limited to
          termination and recovery of damages.
        </P>
      </>
    ),

    c5: (
      <>
        <Head>5. Acknowledgement of Irregular Work Schedule.</Head>
        <P>
          The Independent Contractor acknowledges and accepts that the Services
          may involve irregular hours, rotational shift work, extended hours, or
          night work, including during public holidays and weekends,
          particularly in the context of shutdowns, offshore, or turnaround
          operations.
        </P>
      </>
    ),

    c6head: <Head>6. Site Entry Requirements and Inductions.</Head>,
    c6body: (
      <P>
        The Independent Contractor shall complete all required site-specific
        inductions, safety courses, and certifications before being allowed
        access to any project site. Costs and time associated with such
        requirements shall be borne by the Independent Contractor unless
        otherwise agreed.
      </P>
    ),

    c7: (
      <>
        <Head>7. Relationship.</Head>
        <P>
          The Independent Contractor shall perform the Services as an
          independent contractor and not as an employee, agent, joint venturer,
          or partner of the Company. Nothing in this Agreement shall be
          construed as creating an employer-employee relationship or any
          fiduciary duty between the Parties
        </P>
      </>
    ),

    c8head: <Head>8. Confidentiality.</Head>,
    c8a: (
      <Sub label="(a)">
        <b>Confidential and Proprietary Information.</b> In the course of
        performing the Services, Independent Contractor will be exposed to
        confidential and proprietary information of Company.
        &#8220;Confidential Information&#8221; shall mean any data or
        information that is competitively sensitive material and not generally
        known to the public, including, but not limited to, information relating
        to development and plans, marketing strategies, finance, operations,
        systems, proprietary concepts, documentation, reports, data,
        specifications, proposals, contracts, computer software, source code,
        object code, flow charts, data, databases, inventions, know-how, trade
        secrets, customer lists, customer relationships, customer profiles,
        supplier lists, supplier relationships, supplier profiles, pricing,
        sales estimates, business plans and internal performance results
        relating to the past, present or future business activities, technical
        information, designs, processes, procedures, formulas or improvements,
        which Company considers confidential and proprietary. Independent
        Contractor acknowledges and agrees that the Confidential Information is
        valuable property of Company, developed over a long period of time at
        substantial expense and that it is worthy of protection. If Independent
        Contractor retains any employees or contractors of its own who will
        perform Services hereunder, Independent Contractor shall ensure that
        such employees or contractors execute an agreement no less protective of
        the Company&#8217;s Confidential Information than this Agreement.
      </Sub>
    ),
    c8b: (
      <>
        <Sub label="(b)">
          <b>Confidentiality Obligations.</b>
        </Sub>
        <SubBody>
          Except as otherwise expressly permitted in this Agreement, Independent
          Contractor shall not disclose or use in any manner, directly or
          indirectly, any Confidential Information either during the term of
          this Agreement or at any time thereafter, except as required to
          perform the Services or with Company&#8217;s prior written consent.
          Independent Contractor may, however, use or disclose Confidential
          Information which:
        </SubBody>
      </>
    ),
    "c8b-i": (
      <Roman label="(i)">
        is or becomes public other than through a breach of this Agreement;
      </Roman>
    ),
    "c8b-ii-iii": (
      <>
        <Roman label="(ii)">
          is known to the Independent Contractor prior to the date of this
          Agreement and with respect to which the Independent Contractor does
          not have any obligation of confidentiality; or
        </Roman>
        <Roman label="(iii)">
          is required to be disclosed by law, whether under an order of a court
          or government tribunal or other legal process, provided that
          Independent Contractor informs the Company of such requirement in
          sufficient time to allow the Company to avoid such disclosure by the
          Independent Contractor.
        </Roman>
      </>
    ),
    c8c: (
      <Sub label="(c)">
        <b>Rights in Confidential Information.</b> All Confidential Information
        disclosed to Independent Contractor by Company (i) is and shall remain
        the sole and exclusive property of Company, and (ii) is disclosed or
        permitted to be acquired by Independent Contractor solely in reliance on
        Independent Contractor&#8217;s agreement to maintain the Confidential
        Information in confidence and not to use or disclose the Confidential
        Information to any other person. Except as expressly provided herein,
        this Agreement does not confer any right, license, ownership or other
        interest in or title to the Confidential Information to Independent
        Contractor.
      </Sub>
    ),
    c8d: (
      <Sub label="(d)">
        <b>Irreparable Harm.</b> Independent Contractor acknowledges that use or
        disclosure of any Confidential Information in a manner inconsistent with
        this Agreement will give rise to irreparable injury for which damages
        would not be an adequate remedy. Accordingly, in addition to any other
        legal remedies which may be available at law or in equity, Company shall
        be entitled to equitable or injunctive relief against the unauthorized
        use or disclosure of Confidential Information. Company shall be entitled
        to pursue any other legally permissible remedy available as a result of
        such breach, including but not limited to, damages, both direct and
        consequential. In any action brought by Company under this section,
        Company shall be entitled to recover its attorney&#8217;s fees and costs
        from Independent Contractor.
      </Sub>
    ),

    c9: (
      <>
        <Head>9. Non-Solicit.</Head>
        <P>
          Independent Contractor agrees and covenants that during the term of
          this Agreement and for a period of twelve (12) months following the
          termination of this Agreement, Independent Contractor will not,
          directly or indirectly, solicit any officer, director or employee, or
          any customer, client, supplier or vendor of Company for the purpose of
          inducing such party to terminate its relationship with Company in
          favor of Independent Contractor or another business directly or
          indirectly in competition with Company.
        </P>
      </>
    ),

    c10head: <Head>10. Intellectual Property.</Head>,
    c10a: (
      <Sub label="(a)">
        <b>Proprietary Property.</b> Independent Contractor may in the course of
        the Independent Contractor&#8217;s engagement with the Company conceive,
        develop or contribute to material or information related to the business
        of the Company, including, without limitation, software, technical
        documentation, ideas, inventions (whether or not patentable), hardware,
        know-how, marketing plans, designs, techniques, documentation and
        records, regardless of the form or media, if any, on which such is
        stored (referred to in this Agreement as &#8220;Proprietary
        Property&#8221;). The Company shall exclusively own, and the Independent
        Contractor does hereby assign to the Company, all Proprietary Property
        and all intellectual and industrial property and other rights of any
        kind in or relating to the Proprietary Property, including but not
        limited to all copyright, patent, trade secret and trade-mark rights in
        or relating to the Proprietary Property. Material or information
        conceived, developed or contributed to by the Independent Contractor
        outside work hours on the Company&#8217;s premises or through the use of
        the Company&#8217;s property and/or assets shall also be Proprietary
        Property and be governed by this Agreement if such material or
        information relates to the business of the Company. The Independent
        Contractor shall keep full and accurate records accessible at all times
        to the Company relating to all Proprietary Property and shall promptly
        disclose and deliver to the Company all Proprietary Property.
      </Sub>
    ),
    c10b: (
      <Sub label="(b)">
        <b>Perfection of Assignment.</b> At the reasonable request and at the
        sole expense of the Company, the Independent Contractor shall do all
        reasonable acts necessary and execute all reasonable documentation
        required to vest in the Company the ownership of any of that Proprietary
        Property and all intellectual property rights and other similar rights
        in or relating to the same, including but not limited to providing to
        the Company written assignments of all rights to the Company and any
        other documents required to enable the Company to document rights to
        and/or register patents, copyrights, trade-marks, industrial designs and
        such other protections as the Company considers advisable anywhere in
        the world.
      </Sub>
    ),
    c10c: (
      <Sub label="(c)">
        <b>Moral Rights.</b> Independent Contractor hereby irrevocably and
        unconditionally waives all moral rights the Independent Contractor may
        now or in the future have in any Proprietary Property.
      </Sub>
    ),

    c11head: (
      <Head>
        11. Company-Provided Property and Personal Protective Equipment (PPE)
      </Head>
    ),
    c11a: (
      <Sub label="(a)">
        <b>Provision of Property.</b> The Company may provide the Independent
        Contractor with certain items for use during the term of this Agreement,
        including but not limited to a car, accommodation, personal protective
        equipment (PPE), or other equipment or property (collectively,
        &#8220;Company Property&#8221;).
      </Sub>
    ),
    c11b: (
      <Sub label="(b)">
        <b>Use and Maintenance.</b> The Independent Contractor shall be
        responsible for exercising reasonable care in the use, safekeeping, and
        maintenance of all Company Property. Such property shall be used
        exclusively for purposes directly related to the performance of the
        Services and not for any personal, commercial, or unauthorized use.
      </Sub>
    ),
    c11c: (
      <Sub label="(c)">
        <b>Definition of Damage and Wear.</b> &#8220;Damage&#8221; shall include
        any physical or functional impairment, alteration, or deterioration of
        the Company Property that exceeds what is considered reasonable use.
        This includes, but is not limited to, broken components, excessive
        scratches, dents, stains, missing parts, or any unauthorized
        modification or tampering. &#8220;Fair wear and tear&#8221; refer to the
        natural and expected deterioration of the Company Property arising
        solely from proper and intended use over time, and not from negligence,
        misuse, or abuse.
      </Sub>
    ),
    c11d: (
      <Sub label="(d)">
        <b>Return of Property.</b> All Company Property, including PPE, must be
        returned to the Company within three (3) working days following the
        earlier of (i) termination or (ii) expiration of this Agreement.
      </Sub>
    ),
    c11tail: (
      <P>
        If any Company Property is not returned on time, or is returned with
        damage (excluding fair wear and tear), the Company shall be entitled to
        recover the reasonable cost of repair, replacement, cleaning, or any
        associated loss from the Independent Contractor. The Company may deduct
        such amounts from any service fees payable to the Independent Contractor
        under this Agreement.
      </P>
    ),

    c12: (
      <>
        <Head>12. Health, Safety &amp; Environment (HSE) Compliance.</Head>
        <P>
          The Independent Contractor shall comply fully with all applicable
          health, safety, security, and environmental (HSE) laws, regulations,
          guidelines, and procedures, including those adopted by the Company and
          its clients. The Independent Contractor shall participate in mandatory
          safety briefings, toolbox meetings, and training sessions as required.
          Any violation of HSSE policies shall constitute a material breach of
          this Agreement.
        </P>
        <P>
          The Independent Contractor agrees to undergo random drug and alcohol
          testing during the term of engagement. Refusal to comply or a positive
          result will result in immediate termination without compensation.
        </P>
      </>
    ),

    c13: (
      <>
        <Head>13. Tax and Statutory Compliance.</Head>
        <P>
          The Independent Contractor acknowledges that they are fully
          responsible for declaring and remitting any income tax, employee
          provident fund (EPF), social security (SOCSO), or other statutory
          contributions as required under applicable law. The Company shall not
          be held liable for any non-compliance or penalties arising from the
          Independent Contractor's failure to comply.
        </P>
      </>
    ),

    c14head: <Head>14. Termination.</Head>,
    c14a: (
      <>
        <Sub label="(a)">
          <b>With Cause</b>
        </Sub>
        <SubBody>
          Independent Contractor agrees that Company may terminate this
          Agreement at any time without notice or any further payment if
          Independent Contractor is in breach of any of the terms of this
          Agreement. In the event the Independent Contractor withdraws or fails
          to provide Services after signing this Agreement, such conduct shall
          be considered a material breach.
        </SubBody>
      </>
    ),
    c14b: (
      <>
        <Sub label="(b)">
          <b>Failure to Provide Services</b>
        </Sub>
        <SubBody>
          In the event the Independent Contractor withdraws or fails to provide
          the Services after signing this Agreement, such conduct shall be
          considered a material breach. The Independent Contractor shall be
          liable to compensate the Company for any costs incurred for onboarding
          and/or plant entry preparation, including but not limited to visa or
          work permit processing, travel arrangements, administrative
          processing, or any other preparatory costs. In addition, the
          Independent Contractor shall pay the Company compensation equivalent
          to the agreed number of Services hours under this Agreement multiplied
          by the highest agreed hourly rate stated in this Agreement.
        </SubBody>
      </>
    ),
    c14c: (
      <>
        <Sub label="(c)">
          <b>No Early Termination by the Independent Contractor</b>
        </Sub>
        <SubBody>
          The Independent Contractor shall not terminate this Agreement prior to
          the End Date under any circumstances. The Independent Contractor is
          required to fully perform the Services for the entire contractual
          period as agreed. Any unilateral early termination by the Independent
          Contractor shall constitute a material breach of this Agreement.
        </SubBody>
        <SubBody>
          In such event, the Independent Contractor shall be liable to
          compensate the Company for:
        </SubBody>
        <SubBody>
          (i) any costs incurred for onboarding and/or plant entry preparation,
          including but not limited to visa or work permit processing, travel
          arrangements, administrative processing, or any other preparatory
          costs;
        </SubBody>
        <SubBody>
          (ii) an amount equal to the remaining number of Services hours that
          were scheduled to be performed from the date of termination until the
          End Date, multiplied by the highest agreed hourly rate stated in this
          Agreement; and
        </SubBody>
        <SubBody>
          (iii) any other direct losses incurred by the Company as a result of
          such early termination.
        </SubBody>
        <SubBody>
          The Company shall be entitled to deduct such compensation from any
          final payment due to the Independent Contractor.
        </SubBody>
      </>
    ),
    // The source really does number this "(a)" again, under clause 14.
    c14surviving: (
      <>
        <Sub label="(a)">
          <b>Obligations Surviving Termination of this Agreement.</b>
        </Sub>
        <SubBody>
          All obligations to preserve the Company&#8217;s Confidential
          Information, Proprietary Property and all intellectual property in or
          relating thereto and other warranties and representations which by
          their nature should survive the expiration or termination of this
          Agreement shall continue in full force and effect subsequent to and
          notwithstanding the expiration or termination of this Agreement, and
          shall not affect any rights, remedies, obligations or liabilities of
          the Parties that have accrued up to the date of termination or expiry.
        </SubBody>
      </>
    ),

    c15: (
      <>
        <Head>15. Mutual Representations and Warranties.</Head>
        <P>
          Both Company and Independent Contractor represent and warrant that
          each Party has full power, authority and right to execute and deliver
          this Agreement, has full power and authority to perform its
          obligations under this Agreement, and has taken all necessary action
          to authorise the execution and delivery of this Agreement. No other
          consents are necessary to enter into or perform this Agreement.
        </P>
      </>
    ),

    c16: (
      <>
        <Head>16. Independent Contractor Representation and Warranties.</Head>
        <P>
          Independent Contractor represents and warrants that it has all the
          necessary licenses, permits and registrations, if any, required to
          perform the Services under this Agreement in accordance with
          applicable laws, rules and regulations and that it will perform the
          Services according to the Company&#8217;s specifications and with the
          standard of care prevailing in the industry. The Independent
          Contractor further warrants that all documents, information, and
          representations submitted to the Company, including but not limited to
          identity documents, educational qualifications, professional
          certifications, medical records, health assessments, medical
          histories, and other personal or employment-related records, are
          accurate, truthful, and not forged or falsified. In the event that the
          Company discovers that the Independent Contractor has submitted any
          forged, false, or misleading documents or information, this shall
          constitute a material breach of this Agreement. The Company reserves
          the right to immediately terminate this Agreement, without notice or
          payment in lieu of notice or any liability, effective immediately upon
          discovery of such breach and the Independent Contractor shall be
          liable for any consequences arising from the submission of such
          documents, including but not limited to termination of this Agreement,
          legal action, and compensation for any damages or losses incurred by
          the Company.
        </P>
      </>
    ),

    c17: (
      <>
        <Head>17. Indemnification.</Head>
        <P>
          Independent Contractor shall indemnify and hold harmless Company from
          any damages, claims, liabilities, loss and expenses, including
          reasonable attorney&#8217;s fees, arising out of any act or omission of
          Independent Contractor in performing the Services or the breach of any
          provision of this Agreement by Independent Contractor.
        </P>
      </>
    ),

    c18: (
      <>
        <Head>18. Binding Effect.</Head>
        <P>
          This Agreement shall be binding upon and inure to the benefit of the
          Parties and their respective successors and permitted assigns.
        </P>
      </>
    ),

    c19: (
      <>
        <Head>19. Assignment.</Head>
        <P>
          The interests of Independent Contractor are personal to Independent
          Contractor and cannot be assigned, transferred or sold without the
          prior written consent of Company.
        </P>
      </>
    ),

    c20: (
      <>
        <Head>20. Entire Agreement.</Head>
        <P>
          This Agreement constitutes the entire agreement between the Parties
          hereto with respect the subject matter hereof, and supersedes all
          prior negotiations, understandings and agreements of the Parties.
        </P>
      </>
    ),

    c21: (
      <>
        <Head>21. Amendments.</Head>
        <P>
          No supplement, modification or amendment of this Agreement will be
          binding unless executed in writing by both Parties.
        </P>
      </>
    ),

    c22: (
      <>
        <Head>22. Notices.</Head>
        <P>
          Any notice or other communication given or made to either Party under
          this Agreement shall be in writing and delivered by hand, sent by
          overnight courier service or sent by certified or registered mail,
          return receipt requested, to the address stated above or to another
          address as that Party may subsequently designate by notice, and shall
          be deemed given on the date of delivery.
        </P>
      </>
    ),

    c23: (
      <>
        <Head>23. Waiver.</Head>
        <P>
          Neither Party shall be deemed to have waived any provision of this
          Agreement or the exercise of any rights held under this Agreement
          unless such waiver is made expressly and in writing. Waiver by either
          Party of a breach or violation of any provision of this Agreement
          shall not constitute a waiver of any subsequent or other breach or
          violation.
        </P>
      </>
    ),

    c24: (
      <>
        <Head>24. Further Assurances.</Head>
        <P>
          Each Party agrees that, upon reasonable request by the other Party, it
          shall promptly execute and deliver all such further documents, perform
          all such further acts, and take all necessary steps as may be
          reasonably required to fully effectuate the terms, intent, and purpose
          of this Agreement.
        </P>
      </>
    ),

    c25: (
      <>
        <Head>25. Severability.</Head>
        <P>
          If any provision of this Agreement is held to be invalid, illegal, or
          unenforceable in whole or in part, the remaining provisions shall not
          be affected and shall continue to be valid, legal and enforceable as
          though the invalid, illegal or unenforceable parts had not been
          included in this Agreement.
        </P>
      </>
    ),

    c26: (
      <>
        <Head>26. Governing law and Jurisdiction.</Head>
        <P>
          This Agreement and any dispute or claim arising out of or in
          connection with it or its subject matter, existence, negotiation,
          validity, termination or enforceability (including any
          non-contractual disputes or claims) is governed by, and shall be
          construed in accordance with, laws of Malaysia. The Parties shall
          submit to the exclusive jurisdiction of the courts of Malaysia.
        </P>
      </>
    ),

    execution: (
      <>
        <P>
          This Agreement is executed and entered into as of the Effective Date
          first written above by the duly authorized representatives of the
          Parties. Each Party acknowledges that it has read, understood, and
          agrees to be bound by the terms and conditions of this Agreement.
        </P>
        <P>
          In witness whereof, the Parties hereto have executed this Agreement as
          of the Effective Date first written above.
        </P>
      </>
    ),
    signatures: <SignatureBlock letter={letter} />,
  };
}

// ── Pagination ────────────────────────────────────────────────────────────

/** What sits on each of the source's ten sheets. */
const PAGES: string[][] = [
  ["meta", "tableTop"],
  ["tableBottom", "c2_1", "c3", "c4", "c5", "c6head"],
  ["c6body", "c7", "c8head", "c8a", "c8b", "c8b-i"],
  ["c8b-ii-iii", "c8c", "c8d", "c9", "c10head"],
  ["c10a", "c10b", "c10c", "c11head", "c11a", "c11b"],
  ["c11c", "c11d", "c11tail", "c12", "c13", "c14head"],
  ["c14a", "c14b", "c14c", "c14surviving"],
  ["c15", "c16", "c17", "c18", "c19"],
  ["c20", "c21", "c22", "c23", "c24", "c25", "c26"],
  ["execution", "signatures"],
];

// ── The document ──────────────────────────────────────────────────────────

export function IndependentContractorDocument({
  letter,
}: {
  letter: OfferLetter;
}) {
  const parts = fragments(letter);

  return (
    <div style={documentFont}>
      {PAGES.map((keys, i) => (
        <Sheet
          key={`${letter.id}-contractor-${i}`}
          pageNo={i + 1}
          pageCount={PAGES.length}
          isLast={i === PAGES.length - 1}
          docNo={HEADER_DOC_NO}
        >
          {keys.map((k) => (
            <div key={k}>{parts[k]}</div>
          ))}
        </Sheet>
      ))}
    </div>
  );
}
