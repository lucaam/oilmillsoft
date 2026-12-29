// The contacts that are simply missing make a record incomplete, not wrong (the server's
// customer_quality.WARNINGS): a backend that sends the issues as codes only is read the same way.
const WARNINGS = new Set(['missing_email', 'missing_mobile'])

// data_quality.issues, as codes (["missing_email"]) or as { code, severity } objects, split into
// what is to be corrected and what is only to be completed.
export function qualityIssues(customer) {
  const corrections = []
  const warnings = []
  for (const issue of customer?.data_quality?.issues ?? []) {
    const code = typeof issue === 'string' ? issue : issue?.code
    if (!code) continue
    const severity = typeof issue === 'string' ? (WARNINGS.has(code) ? 'warning' : 'correction') : issue.severity
    if (severity === 'warning') warnings.push(code)
    else corrections.push(code)
  }
  return { corrections, warnings }
}
