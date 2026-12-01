import express from "express";
import { createInvite, listStudents, pageSchema, studentParams, studentTransactions, topup, topupSchema } from "../controllers/parent.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import { allowRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.js";

const router = express.Router();
router.use(protect, allowRoles("parent"));
router.post("/invites", createInvite);
router.get("/students", listStudents);
router.post("/students/:studentId/topup", validate({ params: studentParams, body: topupSchema }), topup);
router.get("/students/:studentId/transactions", validate({ params: studentParams, query: pageSchema }), studentTransactions);
export default router;
