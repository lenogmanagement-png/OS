import { Router, type IRouter } from "express";
import healthRouter from "./health";
import contractsRouter from "./contracts";
import dashboardRouter from "./dashboard";
import attachmentsRouter from "./attachments";

const router: IRouter = Router();

router.use(healthRouter);
router.use(contractsRouter);
router.use(dashboardRouter);
router.use(attachmentsRouter);

export default router;
