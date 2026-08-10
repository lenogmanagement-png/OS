import lenogHeader from "@/assets/lenog-header.jpg";
import type { LeaveApplication, LeaveType } from "@/lib/manpower-timesheet-api";

function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value + "T00:00:00");
  if (isNaN(d.getTime())) return value;
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

const LEAVE_TYPE_TEMPLATE_LABELS: Record<LeaveType, string> = {
  Annual: "Annual Leave (Including Emergency Leave)",
  Compassionate: "Compassionate Leave",
  "Maternity/Paternity": "Maternity/Paternity Leave",
  Unpaid: "Unpaid leave",
};

function Checkbox({ checked }: { checked: boolean }) {
  return (
    <span className="inline-block w-3 h-3 border border-black align-middle mr-1.5 relative top-[-1px]">
      {checked && (
        <span className="absolute inset-0 flex items-center justify-center text-[10px] leading-none">
          ✓
        </span>
      )}
    </span>
  );
}

export function LeaveApplicationDocument({
  application,
  name,
  nric,
  position,
}: {
  application: LeaveApplication;
  name: string;
  nric: string;
  position: string | null;
}) {
  const dateApplied = formatDate(application.dateApplied);

  return (
    <div className="bg-white text-black mx-auto max-w-[820px] p-6 print:p-0 print:max-w-none print:w-full [font-family:Arial,Helvetica,sans-serif] text-[12px] leading-snug border border-black">
      <img src={lenogHeader} alt="Lenog" className="w-full h-auto block" />

      <p className="font-bold text-center border-t border-black mt-1 pt-2 pb-2 text-[15px]">
        EMPLOYEE LEAVE APPLICATION FORM
      </p>

      <table className="w-full border-collapse">
        <tbody>
          <tr>
            <td
              className="border border-black bg-gray-200 font-bold text-center py-1"
              colSpan={5}
            >
              EMPLOYEE INFORMATION
            </td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-1 font-bold w-24">
              Name
            </td>
            <td className="border border-black px-2 py-1 w-4">:</td>
            <td className="border border-black px-2 py-1">{name}</td>
            <td className="border border-black px-2 py-1 font-bold w-20">
              I/C No.
            </td>
            <td className="border border-black px-2 py-1 w-40">{nric}</td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-1 font-bold">
              Position
            </td>
            <td className="border border-black px-2 py-1">:</td>
            <td className="border border-black px-2 py-1">{position || ""}</td>
            <td className="border border-black px-2 py-1 font-bold">
              Date Applied
            </td>
            <td className="border border-black px-2 py-1">{dateApplied}</td>
          </tr>
        </tbody>
      </table>

      <table className="w-full border-collapse mt-2">
        <tbody>
          <tr>
            <td
              className="border border-black bg-gray-200 font-bold text-center py-1"
              colSpan={2}
            >
              LEAVE APPLICATION
            </td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-2 font-bold align-top w-32">
              Leave Type:
            </td>
            <td className="border border-black px-2 py-2 space-y-1">
              {(Object.keys(LEAVE_TYPE_TEMPLATE_LABELS) as LeaveType[]).map(
                (t) => (
                  <div key={t}>
                    <Checkbox checked={application.leaveType === t} />
                    {LEAVE_TYPE_TEMPLATE_LABELS[t]}
                  </div>
                ),
              )}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-2 font-bold align-top">
              Leave Period:
            </td>
            <td className="border border-black px-2 py-2">
              <p>
                From: {formatDate(application.dateFrom)} &nbsp;&nbsp; to:{" "}
                {formatDate(application.dateTo)}
              </p>
              <p className="mt-2">Total Days: {application.totalDays} day(s)</p>
            </td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-2 font-bold align-top">
              Remark:
            </td>
            <td className="border border-black px-2 py-2 align-top">
              <div className="grid grid-cols-2 gap-2">
                <div>{application.remark || ""}</div>
                <div>
                  <p className="font-bold">
                    Leave Balance (after leave application):
                  </p>
                  <p>
                    Annual Leave: {application.annualLeaveBalance ?? ""} day(s)
                  </p>
                  <p>
                    Compassionate Leave:{" "}
                    {application.compassionateLeaveBalance ?? ""} day(s)
                  </p>
                  <p>
                    Maternity/Paternity Leave:{" "}
                    {application.maternityPaternityLeaveBalance ?? ""} day(s)
                  </p>
                </div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      <table className="w-full border-collapse mt-2 text-[10.5px]">
        <tbody>
          <tr>
            <td className="border border-black bg-gray-200 font-bold text-center py-1">
              SUPPORTING DOCUMENTS:
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-2">
              <ul className="list-disc pl-4 space-y-1">
                <li>
                  Compassionate Leave: Attach death certificate/official record.
                  Applicable only for legal spouse, children,
                  biological/adoptive parents or parents-in-law.
                </li>
                <li>
                  Maternity/Paternity Leave: Attach a copy of the front page of
                  the Maternal Health Record Book.
                </li>
                <li>
                  Medical Leave/MC: Medical Certificate (MC) issued by hospital
                  or clinic <strong>must</strong> be submitted within 3 days
                  after coming back to work.
                </li>
              </ul>
            </td>
          </tr>
        </tbody>
      </table>

      <table className="w-full border-collapse mt-2">
        <tbody>
          <tr>
            <td
              className="border border-black bg-gray-200 font-bold text-center py-1"
              colSpan={3}
            >
              APPROVAL
            </td>
          </tr>
          <tr>
            <td className="border border-black px-2 py-1 font-bold w-1/3">
              Employee,
            </td>
            <td className="border border-black px-2 py-1 font-bold w-1/3">
              Acknowledged &amp; approved by Supervisor/PIC,
            </td>
            <td className="border border-black px-2 py-1 font-bold w-1/3">
              Received by HR,
            </td>
          </tr>
          <tr>
            <td className="border border-black px-2 pt-10 pb-2 align-bottom">
              Name: ____________________
              <br />
              Date: ____________________
            </td>
            <td className="border border-black px-2 pt-10 pb-2 align-bottom">
              Name: ____________________
              <br />
              Date: ____________________
            </td>
            <td className="border border-black px-2 pt-10 pb-2 align-bottom">
              Name: ____________________
              <br />
              Date: ____________________
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
