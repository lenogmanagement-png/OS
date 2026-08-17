import type { ClaimSubmission } from "@/lib/manpower-timesheet-api";

function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value + "T00:00:00");
  if (isNaN(d.getTime())) return value;
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

function money(value: string | number): string {
  return Number(value).toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// The claim as a printable form, matching the visual language of the OT and
// leave documents. This is what HR reads, signs and files — the signature
// image is pulled live from the signer's account rather than stored on the
// claim, so replacing it on the profile updates every claim they've signed.
//
// Blank rows are padded out to a minimum so a two-line claim still prints as
// a form rather than as a stub, matching how the paper original looks.
const MIN_PRINTED_ROWS = 8;

export function ClaimDocument({
  claim,
  name,
  nric,
  position,
}: {
  claim: ClaimSubmission;
  name: string;
  nric?: string | null;
  position?: string | null;
}) {
  const padding = Math.max(0, MIN_PRINTED_ROWS - claim.lines.length);

  return (
    <div className="bg-white text-black mx-auto max-w-[820px] p-6 print:p-0 print:max-w-none print:w-full [font-family:Arial,Helvetica,sans-serif] text-[12px] leading-snug border border-black">
      <div className="bg-teal-600 text-white text-center font-bold py-2 text-[16px] tracking-wide">
        EXPENSE CLAIM FORM
      </div>

      <table className="w-full border-collapse">
        <tbody>
          <tr>
            <td className="border border-black px-2 py-1 font-bold w-32 bg-gray-50">
              NAME:
            </td>
            <td className="border border-black px-2 py-1">{name}</td>
            <td className="border border-black px-2 py-1 font-bold w-32 bg-gray-50">
              I/C NO:
            </td>
            <td className="border border-black px-2 py-1">{nric || ""}</td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-1 font-bold bg-gray-50">
              POSITION:
            </td>
            <td className="border border-black px-2 py-1">{position || ""}</td>
            <td className="border border-black px-2 py-1 font-bold bg-gray-50">
              DATE APPLY:
            </td>
            <td className="border border-black px-2 py-1">
              {formatDate(claim.dateApplied)}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-1 font-bold bg-gray-50">
              COMPANY NAME:
            </td>
            <td className="border border-black px-2 py-1">
              {claim.companyName || ""}
            </td>
            <td className="border border-black px-2 py-1 font-bold bg-gray-50">
              CLAIM NO:
            </td>
            <td className="border border-black px-2 py-1">#{claim.id}</td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-1 font-bold bg-gray-50">
              CLAIM FOR:
            </td>
            <td className="border border-black px-2 py-1" colSpan={3}>
              {claim.purpose}
            </td>
          </tr>
        </tbody>
      </table>

      <table className="w-full border-collapse border-t-0">
        <thead>
          <tr className="bg-gray-100">
            <th className="border border-black px-2 py-1 w-10 text-center">
              NO
            </th>
            <th className="border border-black px-2 py-1 w-28 text-left">
              DATE
            </th>
            <th className="border border-black px-2 py-1 w-32 text-left">
              CATEGORY
            </th>
            <th className="border border-black px-2 py-1 text-left">
              DESCRIPTION
            </th>
            <th className="border border-black px-2 py-1 w-28 text-right">
              AMOUNT (RM)
            </th>
          </tr>
        </thead>
        <tbody>
          {claim.lines.map((line, i) => (
            <tr key={line.id}>
              <td className="border border-black px-2 py-1 text-center">
                {i + 1}
              </td>
              <td className="border border-black px-2 py-1">
                {formatDate(line.expenseDate)}
              </td>
              <td className="border border-black px-2 py-1">{line.category}</td>
              <td className="border border-black px-2 py-1">
                {line.description}
              </td>
              <td className="border border-black px-2 py-1 text-right">
                {money(line.amount)}
              </td>
            </tr>
          ))}
          {Array.from({ length: padding }, (_, i) => (
            <tr key={`pad-${i}`}>
              <td className="border border-black px-2 py-1 text-center">
                {claim.lines.length + i + 1}
              </td>
              <td className="border border-black px-2 py-1">&nbsp;</td>
              <td className="border border-black px-2 py-1">&nbsp;</td>
              <td className="border border-black px-2 py-1">&nbsp;</td>
              <td className="border border-black px-2 py-1">&nbsp;</td>
            </tr>
          ))}
          <tr>
            <td
              className="border border-black px-2 py-1 text-right font-bold bg-gray-100"
              colSpan={4}
            >
              TOTAL
            </td>
            <td className="border border-black px-2 py-1 text-right font-bold bg-gray-100">
              {money(claim.totalAmount)}
            </td>
          </tr>
        </tbody>
      </table>

      <div className="grid grid-cols-2 border border-black border-t-0">
        <div className="border-r border-black">
          <div className="border-b border-black bg-gray-100 text-center font-bold py-1">
            Submitted By (Claimant)
          </div>
          {/* No signature image on this half: the claimant submits through
              their own authenticated account, which is the signature. The box
              stays for a wet-ink copy when the form is printed and filed. */}
          <div className="h-[72px] print:h-[60px]" />
          <div className="px-2 pb-2 space-y-1">
            <p>Name : {name}</p>
            <p>Date : {formatDate(claim.dateApplied)}</p>
          </div>
        </div>
        <div>
          <div className="border-b border-black bg-gray-100 text-center font-bold py-1">
            Verified &amp; Approved By (HR)
          </div>
          <div className="relative h-[72px] print:h-[60px] flex items-center justify-center">
            {claim.verifiedByUserId && (
              <img
                src={`/api/signatures/user/${claim.verifiedByUserId}/file`}
                alt={`Signature of ${claim.verifiedByName ?? ""}`}
                className="h-14 print:h-10 object-contain"
              />
            )}
          </div>
          <div className="px-2 pb-2 space-y-1">
            <p>Name : {claim.verifiedByName || ""}</p>
            <p>Position : {claim.verifiedByPosition || ""}</p>
            <p>
              Date :{" "}
              {claim.verifiedSignedAt
                ? new Date(claim.verifiedSignedAt).toLocaleDateString("en-GB")
                : ""}
            </p>
          </div>
        </div>
      </div>

      {!claim.verifiedByUserId && (
        // Only on screen — a printed unsigned form is a blank-signature-box
        // form, which is a normal thing to print and hand over for wet ink.
        <p className="print:hidden text-[11px] text-gray-600 mt-2">
          Not yet signed by HR.
        </p>
      )}
    </div>
  );
}
