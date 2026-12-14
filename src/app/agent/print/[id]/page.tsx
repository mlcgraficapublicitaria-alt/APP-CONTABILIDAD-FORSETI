import { headers } from "next/headers";
import { InvoicePrintPreview } from "@/lib/invoice-print-preview";
import { isForsetiAgentAuthorized } from "@/lib/agent-auth";
import { loadInvoicePrintData } from "@/lib/invoice-print-loader";
export default async function InvoicePrintPage({params}:{params:Promise<{id:string}>}){ const h=await headers(); const req=new Request("https://internal/",{headers:h}); if(!isForsetiAgentAuthorized(req)) return <main>401</main>; const {id}=await params; const data=await loadInvoicePrintData(id); if(!data) return <main>404</main>; return <main className="forseti-print-root"><InvoicePrintPreview form={data.form} summary={data.summary} lines={data.lines}/></main>; }
