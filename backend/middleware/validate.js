import { badRequest } from "../utils/errors.js";

/**
 * Validates req.body / req.params / req.query with zod schemas.
 * Parsed (and stripped of unknown keys) values are put on req.valid — controllers read only from there,
 * so nothing the client sends reaches the database unless a schema allows it.
 */
export const validate = (schemas) => (req, res, next) => {
  req.valid = {};
  for (const part of ["body", "params", "query"]) {
    if (!schemas[part]) continue;
    const result = schemas[part].safeParse(req[part] ?? {});
    if (!result.success) {
      throw badRequest(
        "Validation failed",
        result.error.issues.map((i) => ({ path: [part, ...i.path].join("."), message: i.message }))
      );
    }
    req.valid[part] = result.data;
  }
  next();
};
