import express from "express";
import {
  getStudentDashboard,
  campusPayment,
  getStudentHistory,
} from "../controllers/student.controller.js";

import { protect } from "../middleware/auth.middleware.js";
import { allowRoles } from "../middleware/role.middleware.js";

const router = express.Router();

/* Only students can access these routes */
router.use(protect, allowRoles("student"));

router.get("/dashboard", getStudentDashboard);
router.post("/pay", campusPayment);
router.get("/history", getStudentHistory);

export default router;
