import { Router, type IRouter } from "express";
import {
  statutoryFor,
  CONTRIBUTION_CEILING,
  SENIOR_AGE,
  EPF_SALARY_THRESHOLD,
  EPF_TABLE_CEILING,
  type EpfStatus,
} from "../lib/statutoryTables";

/**
 * The employer statutory contribution rules, as an endpoint.
 *
 * The Payroll Summary and the Support Services claim reach these figures
 * server-side already. The quotation's Statutory Contribution calculator
 * needs the same answer while somebody is typing a salary into it, and
 * `data-app` does not depend on `@workspace/db` — so rather than transcribe
 * three published schedules into the browser bundle (which is exactly the
 * mistranscription risk `lib/statutoryTables.ts` warns about), the quotation
 * asks the server that already owns them.
 *
 * Nothing is read or written here: it is arithmetic over the query string,
 * so it is cheap to call on every keystroke and safe to cache client-side.
 */
const router: IRouter = Router();

/** A query-string number, or 0 — a blank or unparseable figure is not a cost. */
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * `GET /api/statutory/estimate?basic=3000&ot=200&age=45`
 *
 * `age` is optional and genuinely nullable — a quotation line names a
 * position, and often no particular person, so the age is frequently unknown.
 * Omitting it applies the under-60 basis, which is what the claim does for a
 * worker with no IC on file.
 *
 * `status` picks the EPF Third Schedule Part: `citizen` (the default),
 * `permanent-resident` or `non-citizen`. It only changes the answer for a
 * quotation priced around a foreign worker — every worker on this company's
 * payroll is a Malaysian citizen, so the Payroll Summary and the claim leave
 * it at citizen.
 */
router.get("/statutory/estimate", (req, res): void => {
  const basic = num(req.query.basic);
  const ot = num(req.query.ot);
  const rawAge = req.query.age;
  const parsedAge =
    rawAge === undefined || rawAge === "" ? null : Number(rawAge);
  if (parsedAge !== null && (!Number.isFinite(parsedAge) || parsedAge < 0)) {
    res.status(400).json({ error: "Invalid age" });
    return;
  }

  const rawStatus = req.query.status;
  const status: EpfStatus =
    rawStatus === "permanent-resident" || rawStatus === "non-citizen"
      ? rawStatus
      : "citizen";

  res.json({
    ...statutoryFor(basic, ot, parsedAge, status),
    // The constants behind the figures, so the calculator can explain itself
    // without restating them and drifting from the server that applied them.
    rules: {
      ceiling: CONTRIBUTION_CEILING,
      seniorAge: SENIOR_AGE,
      epfSalaryThreshold: EPF_SALARY_THRESHOLD,
      epfTableCeiling: EPF_TABLE_CEILING,
    },
  });
});

export default router;
