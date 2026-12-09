/** Why a connector didn't connect, as its page explains it: its sign-in no longer works, its
 *  server can't be reached, or something else (the server's own error). */
export type ConnectorFailure = "signInExpired" | "unreachable" | "other";

const SIGN_IN = /\b401\b|\b403\b|unauthori[sz]ed|forbidden|invalid[_ ]token|expired[_ ]token|token (has )?expired|invalid_grant|re-?authori[sz]e|needs? (to )?(sign|log) ?in|authentication required/i;
const UNREACHABLE = /error sending request|connection refused|econnrefused|enotfound|getaddrinfo|dns error|timed? ?out|etimedout|network ?error|failed to fetch|couldn't resolve|no route to host|connection reset|econnreset/i;

export function connectorFailure(error: string | undefined | null): ConnectorFailure {
  const text = error ?? "";
  if (SIGN_IN.test(text)) return "signInExpired";
  if (UNREACHABLE.test(text)) return "unreachable";
  return "other";
}
