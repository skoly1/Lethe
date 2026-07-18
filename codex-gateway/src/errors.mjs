export class GatewayError extends Error {
  constructor(status, code, publicMessage, options = {}) {
    super(publicMessage, options);
    this.name = "GatewayError";
    this.status = status;
    this.code = code;
    this.publicMessage = publicMessage;
  }
}

export function asGatewayError(error) {
  if (error instanceof GatewayError) {
    return error;
  }

  return new GatewayError(
    502,
    "codex_unavailable",
    "The Codex companion is unavailable.",
    { cause: error },
  );
}
