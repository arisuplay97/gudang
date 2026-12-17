// @ts-nocheck
import { Router, type IRouter, type ErrorRequestHandler } from "express";
import { OperationError } from "../lib/installation";
import healthRouter from "./health";
import authRouter from "./auth";
import usersRouter from "./users";
import mastersRouter from "./masters";
import itemsRouter from "./items";
import stockInRouter from "./stock-in";
import stockOutRouter from "./stock-out";
import mutationsRouter from "./mutations";
import adjustmentsRouter from "./adjustments";
import opnameRouter from "./opname";
import reportsRouter from "./reports";
import dashboardRouter from "./dashboard";
import dashboardAnalyticsRouter from "./dashboard-analytics";
import returnsRouter from "./returns";
// SIMONA Routers
import branchesRouter from "./branches";
import trackingRouter from "./tracking";
import branchOpsRouter from "./branch-ops";
import spiRouter from "./spi";
import searchRouter from "./search";
import notificationsRouter from "./notifications";
import aiRouter from "./ai";
import branchStocksRouter from "./branch-stocks";
import atkRouter from "./atk";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(usersRouter);
router.use(mastersRouter);
router.use(itemsRouter);
router.use(stockInRouter);
router.use(stockOutRouter);
router.use(mutationsRouter);
router.use(adjustmentsRouter);
router.use(opnameRouter);
router.use(reportsRouter);
router.use(dashboardRouter);
router.use(dashboardAnalyticsRouter);
router.use(returnsRouter);
// SIMONA Routes
router.use(branchesRouter);
router.use(trackingRouter);
router.use(branchOpsRouter);
router.use(spiRouter);
router.use(searchRouter);
router.use(notificationsRouter);
router.use(aiRouter);
router.use(branchStocksRouter);
router.use(atkRouter);

const handleOperationError: ErrorRequestHandler = (err, _req, res, next) => {
  if (err instanceof OperationError) res.status(err.status).json({ error: err.message });
  else next(err);
};
router.use(handleOperationError);

export default router;
