import { GET as downloadPersistedPdf } from "../pdf/route";

/**
 * Closed, read-only print surface for existing invoices.
 * It intentionally delegates to the canonical agent PDF route so the token
 * gate, invoice lookup and persisted bytes remain identical.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return downloadPersistedPdf(request, context);
}
