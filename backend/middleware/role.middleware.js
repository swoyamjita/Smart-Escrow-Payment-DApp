import { forbidden, unauthorized } from "../utils/errors.js";

export const allowRoles =
  (...roles) =>
  (req, res, next) => {
    if (!req.user) throw unauthorized();
    if (!roles.includes(req.user.role)) throw forbidden();
    next();
  };
