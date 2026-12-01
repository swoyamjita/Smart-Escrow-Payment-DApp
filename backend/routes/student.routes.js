import express from "express";
import { dashboard, history, linkParent, linkSchema, pay, paySchema } from "../controllers/student.controller.js";
import { pageSchema } from "../controllers/parent.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import { allowRoles } from "../middleware/role.middleware.js";
import { validate } from "../middleware/validate.js";

const router = express.Router();
router.use(protect, allowRoles("student"));
router.get("/dashboard", dashboard);
router.post("/link", validate({ body: linkSchema }), linkParent);
router.post("/pay", validate({ body: paySchema }), pay);
router.get("/transactions", validate({ query: pageSchema }), history);
export default router;
