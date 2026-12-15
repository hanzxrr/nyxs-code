// Stands in for @ai-sdk/gateway in the app's build (vite.config.ts). The `ai` package imports it
// for Vercel's AI Gateway, the provider it falls back to when a model is named by a string.
// Nyxs always passes a provider's model and never uses the gateway, and the real module was
// 43 KB of the app's start. What `ai` reads of it keeps its meaning here: an error is a gateway
// one only if it carries the gateway's mark (none ever will), and a model named by a string
// fails saying why.

const GATEWAY_ERROR = Symbol.for("vercel.ai.gateway.error");
const AUTH_ERROR = Symbol.for("vercel.ai.gateway.error.GatewayAuthenticationError");

const marked = (error: unknown, mark: symbol): boolean => typeof error === "object" && error !== null && mark in error;

export class GatewayError extends Error {
  readonly isRetryable = false;

  static isInstance(error: unknown): error is GatewayError {
    return marked(error, GATEWAY_ERROR);
  }
}

export class GatewayAuthenticationError extends GatewayError {
  static isInstance(error: unknown): error is GatewayAuthenticationError {
    return marked(error, GATEWAY_ERROR) && marked(error, AUTH_ERROR);
  }
}

function unavailable(): never {
  throw new Error("Nyxs doesn't include Vercel's AI Gateway: pass a provider's model, not a model id.");
}

/** Any of its models or calls says the gateway isn't here. */
export const gateway: unknown = new Proxy(unavailable, { apply: unavailable, get: () => unavailable });

export function createGateway(): never {
  return unavailable();
}
