import express from "express";
import { getConfig, getOne, idParams, listMine, listSchema, metadataSchema, setMetadata } from "../controllers/escrow.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import { validate } from "../middleware/validate.js";

const router = express.Router();
router.get("/config", getConfig);
router.get("/", protect, validate({ query: listSchema }), listMine);
router.get("/:escrowId", protect, validate({ params: idParams }), getOne);
router.patch("/:escrowId/metadata", protect, validate({ params: idParams, body: metadataSchema }), setMetadata);
export default router;
