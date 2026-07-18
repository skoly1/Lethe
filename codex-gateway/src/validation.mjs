import Ajv from "ajv";
import Ajv2020 from "ajv/dist/2020.js";

import { GatewayError } from "./errors.mjs";

const ajvDraft7 = new Ajv({
  allErrors: false,
  strict: false,
  validateFormats: false,
});

const ajvDraft2020 = new Ajv2020({
  allErrors: false,
  strict: false,
  validateFormats: false,
});

const DRAFT_2020_SCHEMA = /^https?:\/\/json-schema\.org\/draft\/2020-12\/schema#?$/;

function validatorForSchema(schema) {
  return typeof schema.$schema === "string" &&
    DRAFT_2020_SCHEMA.test(schema.$schema)
    ? ajvDraft2020
    : ajvDraft7;
}

function assertPlainObject(value, message) {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    throw new GatewayError(400, "invalid_request", message);
  }
}

function inspectJson(value, depth = 0, counter = { value: 0 }) {
  counter.value += 1;
  if (counter.value > 4_000 || depth > 24) {
    throw new GatewayError(
      400,
      "invalid_output_schema",
      "The output schema is too complex.",
    );
  }

  if (value === null || typeof value !== "object") {
    return;
  }

  for (const [key, child] of Object.entries(value)) {
    if (key === "__proto__" || key === "prototype") {
      throw new GatewayError(
        400,
        "invalid_output_schema",
        "The output schema contains a forbidden key.",
      );
    }
    inspectJson(child, depth + 1, counter);
  }
}

function requiredString(value, name, maximum) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new GatewayError(400, "invalid_request", `${name} must be a non-empty string.`);
  }
  if (Buffer.byteLength(value, "utf8") > maximum) {
    throw new GatewayError(413, "request_too_large", `${name} is too large.`);
  }
  return value;
}

export function parseGenerateRequest(value) {
  assertPlainObject(value, "The request body must be a JSON object.");

  const instructions = requiredString(value.instructions, "instructions", 32_768);
  const input = requiredString(value.input, "input", 98_304);
  assertPlainObject(value.outputSchema, "outputSchema must be a JSON Schema object.");

  const schemaBytes = Buffer.byteLength(JSON.stringify(value.outputSchema), "utf8");
  if (schemaBytes > 65_536) {
    throw new GatewayError(
      413,
      "request_too_large",
      "The output schema is too large.",
    );
  }
  inspectJson(value.outputSchema);

  let validate;
  try {
    validate = validatorForSchema(value.outputSchema).compile(value.outputSchema);
  } catch {
    throw new GatewayError(
      400,
      "invalid_output_schema",
      "outputSchema is not a valid JSON Schema.",
    );
  }

  if (value.model !== undefined && typeof value.model !== "string") {
    throw new GatewayError(400, "invalid_model", "model must be a string.");
  }

  return {
    instructions,
    input,
    outputSchema: value.outputSchema,
    model: value.model,
    validateOutput: validate,
  };
}

export function assertGeneratedOutput(result, validate, config) {
  const bytes = Buffer.byteLength(JSON.stringify(result.output), "utf8");
  if (bytes > config.maxOutputBytes) {
    throw new GatewayError(502, "output_too_large", "The model output was too large.");
  }

  if (!validate(result.output)) {
    throw new GatewayError(
      502,
      "invalid_model_output",
      "The model returned an invalid structured response.",
    );
  }
}
