import lenogHeader from "@/assets/lenog-header.jpg";
import contractorSignature from "@/assets/contractor-signature.png";
import type {
  InitialQuotation,
  InitialQuotationLineItem,
} from "@/lib/initial-quotation-api";

const money = (n: number) =>
  n.toLocaleString("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return value;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function InitialQuotationDocument({
  quotation,
  lineItems,
}: {
  quotation: InitialQuotation;
  lineItems: InitialQuotationLineItem[];
}) {
  const total = lineItems.reduce(
    (sum, l) => sum + Number(l.qty || 0) * Number(l.unitPrice || 0),
    0,
  );

  return (
    <div className="bg-white text-black mx-auto max-w-[820px] p-6 print:p-0 print:max-w-none print:w-full [font-family:Arial,Helvetica,sans-serif] text-[12px] leading-tight">
      <img src={lenogHeader} alt="Lenog" className="w-full h-auto block" />

      <div className="flex justify-between mt-3 gap-6">
        <div className="max-w-[55%]">
          <p className="font-bold">{quotation.clientName || ""}</p>
          {(quotation.clientAddress || "")
            .split("\n")
            .filter(Boolean)
            .map((line, i) => (
              <p key={i}>{line}</p>
            ))}
        </div>
        <table className="text-[12px]">
          <tbody>
            <tr>
              <td className="pr-2 font-semibold whitespace-nowrap">
                Quotation
              </td>
              <td className="pr-1">:</td>
              <td className="font-bold">{quotation.quotationNo || ""}</td>
            </tr>
            <tr>
              <td className="pr-2 font-semibold whitespace-nowrap">Your Ref</td>
              <td className="pr-1">:</td>
              <td>{quotation.yourRef || ""}</td>
            </tr>
            <tr>
              <td className="pr-2 font-semibold whitespace-nowrap">From</td>
              <td className="pr-1">:</td>
              <td>{quotation.fromRef || ""}</td>
            </tr>
            <tr>
              <td className="pr-2 font-semibold whitespace-nowrap">SRF No</td>
              <td className="pr-1">:</td>
              <td>{quotation.srfNo || ""}</td>
            </tr>
            <tr>
              <td className="pr-2 font-semibold whitespace-nowrap">Date</td>
              <td className="pr-1">:</td>
              <td>{formatDate(quotation.quotationDate)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p className="mt-2">Attn : {quotation.attentionTo || ""}</p>

      <p className="mt-2 font-bold">
        Subject: {(quotation.subject || "").toUpperCase()}
      </p>
      <p className="mt-2">
        Thank You for your inquiry. We are pleased to submit our quote as
        follows:
      </p>

      <table className="w-full border-collapse mt-2 text-[11px]">
        <thead>
          <tr>
            <th className="border border-black px-1 py-1 w-8">ITEM</th>
            <th className="border border-black px-1 py-1 w-16">CODE</th>
            <th className="border border-black px-1 py-1">DESCRIPTION</th>
            <th className="border border-black px-1 py-1 w-14">UNIT QTY</th>
            <th className="border border-black px-1 py-1 w-14">UNIT</th>
            <th className="border border-black px-1 py-1 w-20">
              UNIT PRICE
              <br />
              (RM)
            </th>
            <th className="border border-black px-1 py-1 w-20">
              TOTAL
              <br />
              (RM)
            </th>
          </tr>
        </thead>
        <tbody>
          {lineItems.length === 0 ? (
            <tr>
              <td
                colSpan={7}
                className="border border-black px-2 py-4 text-center text-gray-500"
              >
                No line items added yet.
              </td>
            </tr>
          ) : (
            lineItems.map((l, i) => (
              <tr key={l.id}>
                <td className="border border-black px-1 py-1 text-center">
                  {i + 1}
                </td>
                <td className="border border-black px-1 py-1">
                  {l.referenceCode || ""}
                </td>
                <td className="border border-black px-1 py-1">
                  {l.description}
                </td>
                <td className="border border-black px-1 py-1 text-center">
                  {l.qty}
                </td>
                <td className="border border-black px-1 py-1 text-center">
                  {l.uom || ""}
                </td>
                <td className="border border-black px-1 py-1 text-right">
                  {money(Number(l.unitPrice))}
                </td>
                <td className="border border-black px-1 py-1 text-right">
                  {money(Number(l.qty) * Number(l.unitPrice))}
                </td>
              </tr>
            ))
          )}
        </tbody>
        {lineItems.length > 0 && (
          <tfoot>
            <tr>
              <td
                colSpan={6}
                className="border border-black px-2 py-1 text-right font-bold"
              >
                TOTAL (RM)
              </td>
              <td className="border border-black px-2 py-1 text-right font-bold">
                {money(total)}
              </td>
            </tr>
          </tfoot>
        )}
      </table>

      <div className="mt-4 text-[11px] space-y-1">
        <p>
          <span className="font-semibold">Payment Term:</span> 30 Days upon
          issuance of invoice
        </p>
        <p>
          <span className="font-semibold">Validity Term:</span> 30 days valid
          from date of issuance
        </p>
        <p className="font-semibold">Notes: -</p>
        <ol className="list-decimal pl-5 space-y-0.5">
          <li>
            Prices are subjected to change without prior notice. We hope that
            our quotation is favourable to you and look forward to receive your
            valued order in due course.
          </li>
          <li>
            All manpower rates quoted are based on the information provided. Any
            thereafter changes to the manhours, as indicated on the timesheet,
            will be charged at the rate stated above.
          </li>
          <li>
            The quotation is based on estimated duration and the daily manpower
            rate. Any additional work beyond this will be considered a cost
            impact.
          </li>
          <li>
            This offered has been prepared based on the information available at
            the time of such preparation. Any variations in specifications or
            scope may render this offer invalid or subject to review and
            re-quotation.
          </li>
          <li>
            A standby rate will be imposed on the customer for our manpower and
            tools, as per the rate stated above.
          </li>
          <li>
            Lenog's job scope is limited to the aforementioned items only. Any
            additional work beyond this will be considered a cost impact.
          </li>
        </ol>
        <p className="font-bold mt-2">
          We trust that our offer complies with your requirements, and we look
          forward to receive your official order soon.
        </p>

        <div className="grid grid-cols-2 gap-8 mt-4">
          <div>
            <p>Yours Faithfully,</p>
            <div className="relative h-16">
              <img
                src={contractorSignature}
                alt="Signature"
                className="absolute bottom-0 left-0 h-14 object-contain"
              />
            </div>
            <p className="border-t border-black pt-1 inline-block min-w-[180px]">
              Jason Ng
            </p>
          </div>
          <div>
            <p>Received by,</p>
            <div className="h-16" />
            <p className="border-t border-black pt-1 inline-block min-w-[180px]">
              &nbsp;
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
