import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import adminUsersRouter from "./adminUsers";
import processOwnershipRouter from "./processOwnership";
import accountProfileRouter from "./accountProfile";
import searchRouter from "./search";
import contractsRouter from "./contracts";
import weeklyProgressRouter from "./weeklyProgress";
import contractAlignmentItemsRouter from "./contractAlignmentItems";
import dashboardRouter from "./dashboard";
import attachmentsRouter from "./attachments";
import timesheetsRouter from "./timesheets";
import manpowerRouter from "./manpower";
import manpowerPersonalDetailsRouter from "./manpowerPersonalDetails";
import signaturesRouter from "./signatures";
import jctSignaturesRouter from "./jctSignatures";
import supportServicesCostPlansRouter from "./supportServicesCostPlans";
import supportServicesSorRouter from "./supportServicesSor";
import supportServicesClaimsRouter from "./supportServicesClaims";
import directSorRouter from "./directSor";
import quotationRunningNumbersRouter from "./quotationRunningNumbers";
import sorRouter from "./scheduleOfRates";
import proposalRouter from "./manpowerProposals";
import activityRouter from "./activity";
import srfManpowerRouter from "./srfManpower";
import initialQuotationsRouter from "./initialQuotations";
import manpowerUtilisationRouter from "./manpowerUtilisation";
import ssoAuthRouter from "./ssoAuth";
import devLoginRouter from "./devLogin";
import contactsRouter from "./contacts";
import companiesRouter from "./companies";
import subDepartmentsRouter from "./subDepartments";
import workspaceRouter from "./workspace";
import aiAssistantRouter from "./aiAssistant";
import hrOfferLettersRouter from "./hrOfferLetters";
import hrPayrollSummaryRouter from "./hrPayrollSummary";
import hrManpowerDatabaseRouter from "./hrManpowerDatabase";
import hrPotentialManpowerRouter from "./hrPotentialManpower";
import documentRevisionsRouter from "./documentRevisions";
import oebtImprovementRouter from "./oebtImprovement";
import oebtCapaRouter from "./oebtCapa";
import capaReadRouter from "./capaRead";
import oebtClientFeedbackRouter from "./oebtClientFeedback";
import oebtWorkloadRouter from "./oebtWorkload";
import operationReportRouter from "./operationReport";
import facilityFormsRouter from "./facilityForms";
import facilityBookingsRouter from "./facilityBookings";
import statutoryRouter from "./statutory";
import transmittalsRouter from "./transmittals";
import tutorialRouter from "./tutorial";
import lenogIntegrationRouter, {
  lenogConnectionAdminRouter,
} from "./lenogIntegration";
import hrmsSyncRouter, { hrmsSyncAdminRouter } from "./hrmsSync";
import hrmsIcpRouter from "./hrmsIcp";
import { requireAuth, requireModule } from "../middlewares/auth";
import { CONTRACT_API_PATHS } from "../lib/module-routes";
const router: IRouter = Router();
// Public — no session required.
router.use(healthRouter);
// Sign-out, "who am I", and Login Monitoring (which gates itself). There is
// no password login — sessions are only made by the Lenog router below.
router.use(authRouter);
// Lenog sign-in, the only way in. Public by necessity: it is how a session
// gets made.
router.use(ssoAuthRouter);
// Development-only sign-in for the workspace preview. Refuses to run in
// production; see the router for its guards.
router.use(devLoginRouter);
// Lenog's server calling this one. No session or cookie: each request
// carries a Lenog-signed JWT, which the router verifies itself.
router.use("/lenog-integration/v1", lenogIntegrationRouter);
// HRMS's server pushing External Manpower changes. No session: each request
// carries an HMAC signature over its body, which the router verifies itself.
router.use("/integrations/hrms/v1", hrmsSyncRouter);
// HRMS's server reading contracts, Daily Manpower SRFs and their revenue for
// the Independent Contractor Payroll link. Bearer ODOS_SYNC_SECRET, checked
// by the router itself (routes/hrmsIcp.ts).
router.use("/integrations/hrms/v1", hrmsIcpRouter);
// Everything below requires an approved, authenticated user.
// (adminUsersRouter layers requireSuperAdmin on top of this internally.)
router.use(requireAuth);
router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  next();
});
// Contract routes formerly relied on sidebar visibility. Enforce reads and
// writes before any handler, upload, or database access; keep shared account,
// company-picker and statutory endpoints independent of Contracts.
router.use(CONTRACT_API_PATHS, requireModule("contract_management"));
// Cover secondary endpoints too (e.g. OEBT image downloads and Facility
// submissions), rather than relying on each register's primary path.
router.use("/hr", requireModule("hr_administration"));
router.use("/oebt", requireModule("oebt"));
router.use("/facility", requireModule("facility_management"));
router.use(adminUsersRouter);
router.use(lenogConnectionAdminRouter);
router.use(hrmsSyncAdminRouter);
router.use(processOwnershipRouter);
router.use(accountProfileRouter);
router.use(searchRouter);
// These named contract routes precede `/contracts/:id`, which would otherwise
// treat "weekly-progress" or "alignment-meeting-items" as a contract ID.
router.use(weeklyProgressRouter);
router.use(contractAlignmentItemsRouter);
router.use(contractsRouter);
router.use(dashboardRouter);
router.use(attachmentsRouter);
router.use(timesheetsRouter);
router.use(manpowerRouter);
router.use(manpowerPersonalDetailsRouter);
router.use(signaturesRouter);
router.use(jctSignaturesRouter);
router.use(supportServicesSorRouter);
router.use(supportServicesCostPlansRouter);
router.use(supportServicesClaimsRouter);
router.use(directSorRouter);
router.use(quotationRunningNumbersRouter);
router.use(sorRouter);
router.use(proposalRouter);
router.use(activityRouter);
router.use(srfManpowerRouter);
router.use(initialQuotationsRouter);
router.use(manpowerUtilisationRouter);
router.use(contactsRouter);
// Below requireAuth: the register is readable by any signed-in user because
// it is a picker on other modules' forms, and gates its own writes on the
// System module. See the router.
router.use(companiesRouter);
router.use(subDepartmentsRouter);
router.use(workspaceRouter);
router.use(aiAssistantRouter);
router.use(hrOfferLettersRouter);
router.use(hrPayrollSummaryRouter);
router.use(hrManpowerDatabaseRouter);
router.use(hrPotentialManpowerRouter);
router.use(documentRevisionsRouter);
router.use(oebtImprovementRouter);
router.use(oebtCapaRouter);
router.use("/integrations/capa/v1", capaReadRouter);
router.use(oebtClientFeedbackRouter);
router.use(oebtWorkloadRouter);
router.use(operationReportRouter);
router.use(facilityFormsRouter);
router.use(facilityBookingsRouter);
router.use(statutoryRouter);
router.use(transmittalsRouter);
// Every signed-in user's own tutorial progress; no module gate, since the
// tutorial is open to everyone.
router.use(tutorialRouter);
export default router;
