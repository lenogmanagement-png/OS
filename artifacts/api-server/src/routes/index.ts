import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import adminUsersRouter from "./adminUsers";
import contractsRouter from "./contracts";
import dashboardRouter from "./dashboard";
import attachmentsRouter from "./attachments";
import timesheetsRouter from "./timesheets";
import manpowerRouter from "./manpower";
import quotationRunningNumbersRouter from "./quotationRunningNumbers";
import sorRouter from "./scheduleOfRates";
import proposalRouter from "./manpowerProposals";
import activityRouter from "./activity";
import srfManpowerRouter from "./srfManpower";
import hseManpowerRouter from "./hseManpower";
import uaucRouter from "./uauc";
import safeManhoursRouter from "./safeManhours";
import hseWeeklyActivitiesRouter from "./hseWeeklyActivities";
import inspectionScheduleRouter from "./inspectionSchedule";
import bocReportsRouter from "./bocReports";
import openActionItemsRouter from "./openActionItems";
import contactsRouter from "./contacts";
import subDepartmentsRouter from "./subDepartments";
import workspaceRouter from "./workspace";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

// Public — no session required.
router.use(healthRouter);
router.use(authRouter);

// Everything below requires an approved, authenticated user.
// (adminUsersRouter layers requireSuperAdmin on top of this internally.)
router.use(requireAuth);

router.use(adminUsersRouter);
router.use(contractsRouter);
router.use(dashboardRouter);
router.use(attachmentsRouter);
router.use(timesheetsRouter);
router.use(manpowerRouter);
router.use(quotationRunningNumbersRouter);
router.use(sorRouter);
router.use(proposalRouter);
router.use(activityRouter);
router.use(srfManpowerRouter);
router.use(hseManpowerRouter);
router.use(uaucRouter);
router.use(safeManhoursRouter);
router.use(hseWeeklyActivitiesRouter);
router.use(inspectionScheduleRouter);
router.use(bocReportsRouter);
router.use(openActionItemsRouter);
router.use(contactsRouter);
router.use(subDepartmentsRouter);
router.use(workspaceRouter);

export default router;
