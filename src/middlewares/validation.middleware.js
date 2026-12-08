import createError from "http-errors";

import { handlePromise } from "#lib/promise.lib.js";

// Rejects HTML markup in any string value and field names that could change
// a MongoDB query or an object prototype. Throws 400. Validates in place:
// Express 5 exposes req.query as a getter, so it must not be reassigned.
const rejectUnsafeKeys = (value) => {
  if (typeof value === "string" && /<[^>]*>/.test(value)) {
    throw createError(400, "HTML markup is not allowed in request data");
  }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (
      key.startsWith("$") ||
      key.includes(".") ||
      ["__proto__", "constructor", "prototype"].includes(key)
    ) {
      throw createError(400, "Unsafe request field name");
    }
    rejectUnsafeKeys(child);
  }
};

const validateDto = (schema) =>
  handlePromise(async (req, res, next) => {
    // Express 5 leaves req.body undefined when no body was parsed; Joi would accept that.
    const { value, error } = schema.validate(req.body ?? {}, {
      abortEarly: false,
    });
    if (error) {
      const errorMessages = error.details.map(({ message }) => message);
      throw createError(400, `Validation failed: ${errorMessages.join(", ")}`);
    }
    req.body = value;
    next();
  });

export { rejectUnsafeKeys, validateDto };
