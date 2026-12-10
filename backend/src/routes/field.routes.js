import { Router } from "express";
import { authenticate, authorizeRoles } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import {
    createFieldSchema,
    fieldKeyParamSchema,
    listFieldsQuerySchema,
    unknownLabelsQuerySchema,
    updateFieldSchema,
} from "../validators/field.schema.js";
import {
    createField,
    deactivateField,
    listFields,
    listUnknownLabels,
    updateField,
} from "../controllers/field.controller.js";

const router = Router();

// Every route needs a logged-in user
router.use(authenticate);

const adminOnly = authorizeRoles("admin");

// ---- any logged-in user: the review form reads the registry
router.get("/", validate(listFieldsQuerySchema, "query"), listFields);

// ---- admins only
// MUST be before any "/:key" route, or "unknown-labels" would be read as a key
router.get("/unknown-labels", adminOnly, validate(unknownLabelsQuerySchema, "query"), listUnknownLabels);

router.post("/", adminOnly, validate(createFieldSchema, "body"), createField);
router.put("/:key", adminOnly, validate(fieldKeyParamSchema, "params"), validate(updateFieldSchema, "body"), updateField);
router.delete("/:key", adminOnly, validate(fieldKeyParamSchema, "params"), deactivateField);

export default router;