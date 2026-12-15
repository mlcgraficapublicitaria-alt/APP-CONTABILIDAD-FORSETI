import { redirect } from "next/navigation";
import { ForsetiShellHeader } from "@/app/forseti-shell-header";
import { getDefaultMonthLabel, SECTIONS } from "@/app/navigation";
import { SectionNav } from "@/app/section-nav";
import { ToolsNav } from "@/app/tools-nav";
import { hasValidSession } from "@/lib/auth";
import { FacturacionClient } from "./facturacion-client";

export default async function FacturacionPage() {
  if (!(await hasValidSession())) {
    redirect("/login");
  }

  const selectedMonth = getDefaultMonthLabel();

  return (
    <div className="min-h-screen bg-[#0b1020] text-white">
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-6 py-10">
        <ForsetiShellHeader />

        <section className="flex flex-col items-center gap-4 border-b border-white/10 pb-5">
          <SectionNav sections={SECTIONS} selectedMonth={selectedMonth} activeSectionOverride="herramientas" />
          <div className="flex w-full justify-center border-t border-white/10 pt-4">
            <ToolsNav activeTool="facturacion" />
          </div>
        </section>

        <section className="rounded-2xl border border-[#87ba2f]/25 bg-[linear-gradient(135deg,rgba(135,186,47,0.18),rgba(15,23,42,0.38))] p-5 text-center shadow-sm backdrop-blur">
          <div className="flex flex-col items-center justify-center gap-4 text-center">
            <div className="flex w-full max-w-3xl flex-col items-center text-center">
              <p className="w-full text-center text-sm font-semibold uppercase tracking-[0.22em] text-[#b3d87d]">
                Facturación
              </p>
              <h1 className="mx-auto mt-2 w-full max-w-2xl text-center text-3xl font-semibold text-white">
                Generador de facturas con plantilla visual
              </h1>
              <p className="mx-auto mt-3 w-full max-w-2xl text-center text-sm leading-6 text-slate-200">
                Crea facturas desde el formulario, calcula la base, el IVA y el IRPF, y deja el documento preparado para imprimirlo o guardarlo en PDF directamente desde Forseti.
              </p>
            </div>
          </div>
        </section>

        <FacturacionClient />
      </main>
    </div>
  );
}
