// Structured events are sent to the deployment's application log. Never include credentials or tokens.
export function securityAudit(event: string, details: Record<string, number | string | null> = {}) {
  console.info(JSON.stringify({ category: 'security_audit', event, at: new Date().toISOString(), ...details }));
}
