import { Router, type IRouter } from "express";
import healthRouter from "./health";
import contractsRouter from "./contracts";
import dashboardRouter from "./dashboard";
import attachmentsRouter from "./attachments";
import timesheetsRouter from "./timesheets";
import manpowerRouter from "./manpower";
import sorRouter from "./scheduleOfRates";
import lineItemsRouter from "./srfLineItems";
import proposalRouter from "./manpowerProposals";
import activityRouter from "./activity";
import srfManpowerRouter from "./srfManpower";

const router: IRouter = Router();

router.use(healthRouter);
router.use(contractsRouter);
router.use(dashboardRouter);
router.use(attachmentsRouter);
router.use(timesheetsRouter);
router.use(manpowerRouter);
router.use(sorRouter);
router.use(lineItemsRouter);
router.use(proposalRouter);
router.use(activityRouter);
router.use(srfManpowerRouter);

export default router;
