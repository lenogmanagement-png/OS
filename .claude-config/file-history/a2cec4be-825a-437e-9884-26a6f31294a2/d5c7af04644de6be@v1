import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import adminUsersRouter from "./adminUsers";
import processOwnershipRouter from "./processOwnership";
import accountProfileRouter from "./accountProfile";
import searchRouter from "./search";
import contractsRouter from "./contracts";
import weeklyProgressRouter from "./weeklyProgress";
import dashboardRouter from "./dashboard";
import attachmentsRouter from "./attachments";
import timesheetsRouter from "./timesheets";
import manpowerRouter from "./manpower";
import manpowerPersonalDetailsRouter from "./manpowerPersonalDetails";
import signaturesRouter from "./signatures";
import jctSignaturesRouter from "./jctSignatures";
import supportServicesSorRouter from "./supportServicesSor";
import supportServicesClaimsRouter from "./supportServicesClaims";
import directSorRouter from "./directSor";
import quotationRunningNumbersRouter from "./quotationRunningNumbers";
import sorRouter from "./scheduleOfRates";
import proposalRouter from "./manpowerProposals";
import activityRouter from "./activity";
import srfManpowerRouter from "./srfManpower";
import hseManpowerRouter from "./hseManpower";
import hseManpowerDatabaseRouter from "./hseManpowerDatabase";
import uaucRouter from "./uauc";
import safeManhoursRouter from "./safeManhours";
import hseWeeklyActivitiesRouter from "./hseWeeklyActivities";
import hseAwarenessProgramsRouter from "./hseAwarenessPrograms";
import inspectionScheduleRouter from "./inspectionSchedule";
import ppeInspectionsRouter from "./ppeInspections";
import siteInspectionsRouter from "./siteInspections";
import bocReportsRouter from "./bocReports";
import openActionItemsRouter from "./openActionItems";
import hseMeetingsRouter from "./hseMeetings";
import incidentRegisterRouter from "./incidentRegister";
import initialQuotationsRouter from "./initialQuotations";
import manpowerUtilisationRouter from "./manpowerUtilisation";
import manpowerAuthRouter from "./manpowerAuth";
import adminManpowerUsersRouter from "./adminManpowerUsers";
import manpowerTimesheetsRouter from "./manpowerTimesheets";
import manpowerLeaveAttachmentsRouter from "./manpowerLeaveAttachments";
import manpowerTimesheetAttachmentsRouter from "./manpowerTimesheetAttachments";
import manpowerOvertimeAttachmentsRouter from "./manpowerOvertimeAttachments";
import manpowerOvertimeRouter from "./manpowerOvertime";
import manpowerClaimsRouter from "./manpowerClaims";
import manpowerClaimAttachmentsRouter from "./manpowerClaimAttachments";
import adminManpowerClaimsRouter from "./adminManpowerClaims";
import adminManpowerOvertimeRouter from "./adminManpowerOvertime";
import adminManpowerLeaveRouter from "./adminManpowerLeave";
import adminManpowerRecordsRouter from "./adminManpowerRecords";
import contactsRouter from "./contacts";
import companiesRouter from "./companies";
import subDepartmentsRouter from "./subDepartments";
import workspaceRouter from "./workspace";
import aiAssistantRouter from "./aiAssistant";
import employeesRouter from "./employees";
import hrOfferLettersRouter from "./hrOfferLetters";
import hrPayrollSummaryRouter from "./hrPayrollSummary";
import documentRevisionsRouter from "./documentRevisions";
import oebtImprovementRouter from "./oebtImprovement";
import oebtCapaRouter from "./oebtCapa";
import oebtClientFeedbackRouter from "./oebtClientFeedback";
import facilityFormsRouter from "./facilityForms";
import facilityBookingsRouter from "./facilityBookings";
import statutoryRouter from "./statutory";
import transmittalsRouter from "./transmittals";
import hrmsTrainingRouter from "./hrmsTraining";
import hrmsRecruitmentRouter from "./hrmsRecruitment";
import hrmsSurveyRouter from "./hrmsSurvey";
import hrmsDashboardRouter from "./hrmsDashboard";
import hrmsLinkingRouter from "./hrmsLinking";
import hseReferenceRouter from "./hseReference";
import hseExternalProjectsRouter from "./hseExternalProjects";
import hseRiskRegisterRouter from "./hseRiskRegister";
import hsePpeRouter from "./hsePpe";
import hseCompetencyRouter from "./hseTrainingMatrix";
import hseDashboardRouter from "./hseDashboard";
import hseToolboxRouter from "./hseToolbox";
import hseScheduledWasteRouter from "./hseScheduledWaste";
import toolboxAttendanceRouter from "./toolboxAttendance";
import { requireAuth, enforceViewOnly } from "../middlewares/auth";
const router: IRouter = Router();
// Public — no session required.
router.use(healthRouter);
router.use(authRouter);
router.use(manpowerAuthRouter);
router.use(manpowerTimesheetsRouter);
router.use(manpowerLeaveAttachmentsRouter);
router.use(manpowerTimesheetAttachmentsRouter);
router.use(manpowerOvertimeAttachmentsRouter);
router.use(manpowerOvertimeRouter);
// Manpower self-service: gates itself with requireManpowerAuth, so it belongs
// above the staff requireAuth line with its siblings.
router.use(manpowerClaimAttachmentsRouter);
router.use(manpowerClaimsRouter);
// Toolbox attendance sign-in, reached by scanning a meeting's QR code. Public
// on purpose — the site crew signing in have no account — and gated instead
// by an unguessable per-meeting token. See the router for what that means for
// what it will and won't return.
router.use(toolboxAttendanceRouter);
// Everything below requires an approved, authenticated user.
// (adminUsersRouter layers requireSuperAdmin on top of this internally.)
router.use(requireAuth);
// Sits immediately behind the session gate so it covers every staff route
// below, including the contract-side ones that have no module gate of their
// own. Reads are untouched; only writes into a module the user holds
// view-only are refused. See `enforceViewOnly`.
router.use(enforceViewOnly);
router.use(adminUsersRouter);
router.use(processOwnershipRouter);
router.use(accountProfileRouter);
router.use(searchRouter);
// Ahead of contractsRouter on purpose: that router owns `/contracts/:id`,
// which would otherwise swallow `/contracts/weekly-progress` and reject it as
// a non-numeric id.
router.use(weeklyProgressRouter);
router.use(contractsRouter);
router.use(dashboardRouter);
router.use(attachmentsRouter);
router.use(timesheetsRouter);
router.use(manpowerRouter);
router.use(manpowerPersonalDetailsRouter);
router.use(signaturesRouter);
router.use(jctSignaturesRouter);
router.use(supportServicesSorRouter);
router.use(supportServicesClaimsRouter);
router.use(directSorRouter);
router.use(quotationRunningNumbersRouter);
router.use(sorRouter);
router.use(proposalRouter);
router.use(activityRouter);
router.use(srfManpowerRouter);
router.use(hseManpowerRouter);
router.use(hseManpowerDatabaseRouter);
router.use(uaucRouter);
router.use(safeManhoursRouter);
router.use(hseWeeklyActivitiesRouter);
router.use(hseAwarenessProgramsRouter);
router.use(ppeInspectionsRouter);
router.use(siteInspectionsRouter);
router.use(inspectionScheduleRouter);
router.use(bocReportsRouter);
router.use(openActionItemsRouter);
router.use(hseMeetingsRouter);
router.use(incidentRegisterRouter);
router.use(hseToolboxRouter);
router.use(hseScheduledWasteRouter);
router.use(initialQuotationsRouter);
router.use(manpowerUtilisationRouter);
router.use(adminManpowerUsersRouter);
router.use(adminManpowerLeaveRouter);
router.use(adminManpowerOvertimeRouter);
router.use(adminManpowerClaimsRouter);
router.use(adminManpowerRecordsRouter);
router.use(contactsRouter);
// Below requireAuth: the register is readable by any signed-in user because
// it is a picker on other modules' forms, and gates its own writes on the
// System module. See the router.
router.use(companiesRouter);
router.use(subDepartmentsRouter);
router.use(workspaceRouter);
router.use(aiAssistantRouter);
router.use(employeesRouter);
router.use(hrOfferLettersRouter);
router.use(hrPayrollSummaryRouter);
router.use(documentRevisionsRouter);
router.use(oebtImprovementRouter);
router.use(oebtCapaRouter);
router.use(oebtClientFeedbackRouter);
router.use(facilityFormsRouter);
router.use(facilityBookingsRouter);
router.use(statutoryRouter);
router.use(transmittalsRouter);
router.use(hrmsTrainingRouter);
router.use(hrmsRecruitmentRouter);
router.use(hrmsSurveyRouter);
router.use(hrmsDashboardRouter);
router.use(hrmsLinkingRouter);
router.use(hseReferenceRouter);
router.use(hseExternalProjectsRouter);
router.use(hseRiskRegisterRouter);
router.use(hsePpeRouter);
router.use(hseCompetencyRouter);
router.use(hseDashboardRouter);
export default router;
