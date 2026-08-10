import lenogHeader from "@/assets/lenog-header.jpg";
import type {
  TimesheetPeriod,
  TimesheetEntry,
} from "@/lib/manpower-timesheet-api";
import { defaultRemarkFor, toLocalDateString } from "@/lib/malaysia-holidays";

function dayLabel(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  const weekday = d.toLocaleDateString("en-US", { weekday: "short" });
  return `${d.getDate()}-${d.toLocaleDateString("en-US", { month: "short" })} (${weekday})`;
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value + "T00:00:00");
  if (isNaN(d.getTime())) return value;
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

function datesBetween(start: string, end: string): string[] {
  const dates: string[] = [];
  let cur = new Date(start + "T00:00:00");
  const last = new Date(end + "T00:00:00");
  while (cur <= last) {
    dates.push(toLocalDateString(cur));
    cur = new Date(cur.getTime() + 24 * 60 * 60 * 1000);
  }
  return dates;
}

export function ManpowerTimesheetDocument({
  period,
  entries,
  name,
  position,
}: {
  period: TimesheetPeriod;
  entries: TimesheetEntry[];
  name: string;
  position: string | null;
}) {
  const dates = datesBetween(period.dateStart, period.dateEnd);
  const entryByDate = new Map(entries.map((e) => [e.date, e]));
  const year = new Date(period.dateStart + "T00:00:00").getFullYear();

  let workingDays = 0;
  let normalOt = 0;
  let sunPhOt = 0;
  entries.forEach((e) => {
    if (e.timeIn || e.timeOut || e.normalHours) workingDays += 1;
    normalOt += Number(e.normalOtHours) || 0;
    sunPhOt += Number(e.sunPhOtHours) || 0;
  });

  return (
    <div className="bg-white text-black mx-auto max-w-[820px] p-6 print:p-0 print:max-w-none print:w-full [font-family:Arial,Helvetica,sans-serif] text-[11px] leading-tight border border-black">
      <img src={lenogHeader} alt="Lenog" className="w-full h-auto block" />

      <p className="font-bold border-t border-black mt-1 pt-1 px-1 text-[13px]">
        TIMESHEET &amp; REMARK
      </p>

      <table className="w-full border-collapse text-[11px]">
        <tbody>
          <tr>
            <td className="border border-black px-1.5 py-1 font-bold w-16">
              NAME
            </td>
            <td className="border border-black px-1.5 py-1 w-2">:</td>
            <td className="border border-black px-1.5 py-1">{name}</td>
            <td className="border border-black px-1.5 py-1 font-bold w-20">
              LOCATION:
            </td>
            <td className="border border-black px-1.5 py-1">
              {period.location || "PLANT 1 / PLANT 2"}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-1.5 py-1 font-bold">
              POSITION:
            </td>
            <td className="border border-black px-1.5 py-1">:</td>
            <td className="border border-black px-1.5 py-1">
              {position || ""}
            </td>
            <td className="border border-black px-1.5 py-1 font-bold">
              CLIENT:
            </td>
            <td className="border border-black px-1.5 py-1">
              {period.client || ""}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-1.5 py-1 font-bold">
              DATE START:
            </td>
            <td className="border border-black px-1.5 py-1">:</td>
            <td className="border border-black px-1.5 py-1">
              {formatDate(period.dateStart)}
            </td>
            <td className="border border-black px-1.5 py-1 font-bold">
              SRF REF.:
            </td>
            <td className="border border-black px-1.5 py-1">
              {period.srfRef || ""}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-1.5 py-1 font-bold">
              DATE END:
            </td>
            <td className="border border-black px-1.5 py-1">:</td>
            <td className="border border-black px-1.5 py-1">
              {formatDate(period.dateEnd)}
            </td>
            <td className="border border-black px-1.5 py-1 font-bold">YEAR:</td>
            <td className="border border-black px-1.5 py-1">{year}</td>
          </tr>
        </tbody>
      </table>

      <table className="w-full border-collapse mt-0 text-[10px]">
        <thead>
          <tr>
            <th className="border border-black px-1 py-1 w-16">Date</th>
            <th className="border border-black px-1 py-1 w-14">Time In</th>
            <th className="border border-black px-1 py-1 w-14">Time Out</th>
            <th className="border border-black px-1 py-1 w-12">
              Normal
              <br />
              Hours
            </th>
            <th className="border border-black px-1 py-1 w-12">
              Normal
              <br />
              OT
              <br />
              Hours
            </th>
            <th className="border border-black px-1 py-1 w-12">
              Sun/PH
              <br />
              OT
              <br />
              Hours
            </th>
            <th className="border border-black px-1 py-1">Work Description</th>
            <th className="border border-black px-1 py-1 w-40">
              Sign &amp; Remark (By End User)
            </th>
          </tr>
        </thead>
        <tbody>
          {dates.map((date) => {
            const e = entryByDate.get(date);
            return (
              <tr key={date}>
                <td className="border border-black px-1 py-0.5 font-medium whitespace-nowrap">
                  {dayLabel(date)}
                </td>
                <td className="border border-black px-1 py-0.5 text-center">
                  {e?.timeIn || ""}
                </td>
                <td className="border border-black px-1 py-0.5 text-center">
                  {e?.timeOut || ""}
                </td>
                <td className="border border-black px-1 py-0.5 text-center">
                  {e?.normalHours || ""}
                </td>
                <td className="border border-black px-1 py-0.5 text-center">
                  {e?.normalOtHours || ""}
                </td>
                <td className="border border-black px-1 py-0.5 text-center">
                  {e?.sunPhOtHours || ""}
                </td>
                <td className="border border-black px-1 py-0.5">
                  {e?.workDescription || ""}
                </td>
                <td className="border border-black px-1 py-0.5">
                  {e?.endUserSignRemark || defaultRemarkFor(date)}
                </td>
              </tr>
            );
          })}
          <tr>
            <td colSpan={6} className="border border-black"></td>
            <td className="border border-black px-1.5 py-0.5 font-bold text-right">
              TOTAL WORKING (DAYS)
            </td>
            <td className="border border-black px-1.5 py-0.5 text-center font-bold">
              {workingDays}
            </td>
          </tr>
          <tr>
            <td colSpan={6} className="border border-black"></td>
            <td className="border border-black px-1.5 py-0.5 font-bold text-right">
              TOTAL NORMAL OVERTIME (HOURS)
            </td>
            <td className="border border-black px-1.5 py-0.5 text-center font-bold">
              {normalOt.toFixed(2)}
            </td>
          </tr>
          <tr>
            <td colSpan={6} className="border border-black"></td>
            <td className="border border-black px-1.5 py-0.5 font-bold text-right">
              TOTAL SUN &amp; PH OVERTIME (HOURS)
            </td>
            <td className="border border-black px-1.5 py-0.5 text-center font-bold">
              {sunPhOt.toFixed(2)}
            </td>
          </tr>
        </tbody>
      </table>

      <table className="w-full border-collapse text-[11px]">
        <tbody>
          <tr>
            <td className="border border-black px-2 py-1 font-bold text-center w-1/3">
              Prepared By:
            </td>
            <td className="border border-black px-2 py-1 font-bold text-center w-1/3">
              Verified By:
            </td>
            <td className="border border-black px-2 py-1 font-bold text-center w-1/3">
              Approved By:
            </td>
          </tr>
          <tr>
            <td className="border border-black px-2 pt-8 pb-1 align-bottom">
              Name :<br />
              Position :<br />
              Date:
            </td>
            <td className="border border-black px-2 pt-8 pb-1 align-bottom">
              Name :<br />
              Position :<br />
              Date:
            </td>
            <td className="border border-black px-2 pt-8 pb-1 align-bottom">
              Name :<br />
              Position :<br />
              Date:
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
