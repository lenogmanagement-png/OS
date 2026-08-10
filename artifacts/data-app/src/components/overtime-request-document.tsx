import type { OvertimeRequest } from "@/lib/manpower-timesheet-api";

function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value + "T00:00:00");
  if (isNaN(d.getTime())) return value;
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

export function OvertimeRequestDocument({
  request,
  name,
}: {
  request: OvertimeRequest;
  name: string;
}) {
  return (
    <div className="bg-white text-black mx-auto max-w-[820px] p-6 print:p-0 print:max-w-none print:w-full [font-family:Arial,Helvetica,sans-serif] text-[12px] leading-snug border border-black">
      <div className="bg-teal-600 text-white text-center font-bold py-2 text-[16px] tracking-wide">
        APPLICATION FOR OVERTIME WORK
      </div>

      <table className="w-full border-collapse">
        <tbody>
          <tr>
            <td className="border border-black px-2 py-1 font-bold w-32 bg-gray-50">
              NAME:
            </td>
            <td className="border border-black px-2 py-1" colSpan={3}>
              {name}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-1 font-bold bg-gray-50">
              DATE APPLY:
            </td>
            <td className="border border-black px-2 py-1" colSpan={3}>
              {formatDate(request.dateApplied)}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-1 font-bold bg-gray-50">
              COMPANY NAME:
            </td>
            <td className="border border-black px-2 py-1" colSpan={3}>
              {request.companyName || ""}
            </td>
          </tr>
          <tr>
            <td
              className="border border-black px-2 py-1 text-center font-bold underline bg-gray-50"
              colSpan={4}
            >
              Approval here is granted to work overtime and details are as
              below:
            </td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-1 font-bold bg-gray-50">
              DATE OT:
            </td>
            <td className="border border-black px-2 py-1" colSpan={3}>
              {formatDate(request.dateOt)}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-1 font-bold bg-gray-50">
              TIME:
            </td>
            <td className="border border-black px-2 py-1 text-center font-bold w-1/4">
              FROM
            </td>
            <td className="border border-black px-2 py-1 w-1/4">
              {request.timeFrom}
            </td>
            <td className="border border-black px-2 py-1 text-center font-bold w-1/6">
              TO
            </td>
          </tr>
          <tr>
            <td
              className="border border-black px-2 py-2 font-bold align-top bg-gray-50"
              colSpan={4}
            >
              *PURPOSE OF WORKING EXTRA TIME:-
              <p className="font-normal mt-1">{request.purpose}</p>
            </td>
          </tr>
        </tbody>
      </table>

      <table className="w-full border-collapse mt-2">
        <tbody>
          <tr>
            <td className="border border-black bg-teal-600 text-white font-bold text-center py-1 w-1/2">
              REQUESTOR
            </td>
            <td className="border border-black bg-teal-600 text-white font-bold text-center py-1 w-1/2">
              APPROVER
            </td>
          </tr>
          <tr>
            <td className="border border-black px-2 pt-8 pb-1">SIGNATURE:</td>
            <td className="border border-black px-2 pt-8 pb-1">SIGNATURE:</td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-1">NAME: {name}</td>
            <td className="border border-black px-2 py-1">NAME:</td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-1">POSITION:</td>
            <td className="border border-black px-2 py-1">POSITION:</td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-1">DATE:</td>
            <td className="border border-black px-2 py-1">DATE:</td>
          </tr>
          <tr>
            <td
              className="border border-black bg-teal-600 text-white px-2 py-1.5 text-[10.5px]"
              colSpan={2}
            >
              <span className="underline font-bold">NOTE:</span> All extra
              working hours must be planned and approval from the superior is a
              mandatory. NO COMPUTER SCANNED SIGNATURE IS ALLOWED.
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
