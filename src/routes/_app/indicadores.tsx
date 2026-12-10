import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@/lib/auth/guards";
import { MetricsPage } from "@/components/ecg/OperationalPages";

export const Route = createFileRoute("/_app/indicadores")({
  head: () => ({ meta: [{ title: "Indicadores — CardioTriagem" }, { name: "description", content: "Indicadores da plataforma de priorização de ECGs." }, { property: "og:title", content: "Indicadores — CardioTriagem" }, { property: "og:description", content: "Indicadores da plataforma de priorização de ECGs." }] }),
  beforeLoad: requirePermission("metrics:read"),
  component: MetricsPage,
});
