import { Router, type IRouter } from "express";
import {
  statutoryFor,
  CONTRIBUTION_CEILING,
  SENIOR_AGE,
  EPF_RATE,
  EPF_RATE_ABOVE_THRESHOLD,
  EPF_RATE_SENIOR,
  EPF_SALARY_THRESHOLD,
} from "../lib/statutoryTables";

/**
 * The employer statutory contribution rules, as an endpoint.
 *
 * The Payroll Summary and the Support Services claim reach these figures
 * server-side already. The quotation's Statutory Contribution calculator
 * needs the same answer while somebody is typing a salary into it, and
 * `data-app` does not depend on `@workspace/db` — so rather than transcribe
 * two 65-band published tables into the browser bundle (which is exactly the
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

  res.json({
    ...statutoryFor(basic, ot, parsedAge),
    // The constants behind the figures, so the calculator can explain itself
    // without restating them and drifting from the server that applied them.
    rules: {
      ceiling: CONTRIBUTION_CEILING,
      seniorAge: SENIOR_AGE,
      epfRate: EPF_RATE,
      epfRateAboveThreshold: EPF_RATE_ABOVE_THRESHOLD,
      epfRateSenior: EPF_RATE_SENIOR,
      epfSalaryThreshold: EPF_SALARY_THRESHOLD,
    },
  });
});

export default router;
