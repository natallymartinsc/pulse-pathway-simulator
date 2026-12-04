import { createFileRoute } from "@tanstack/react-router";
import { MetricsPage } from "@/components/ecg/OperationalPages";

export const Route = createFileRoute("/indicadores")({
  head: () => ({ meta: [{ title: "Indicadores — CardioTriagem" }, { name: "description", content: "Indicadores da plataforma de priorização de ECGs." }, { property: "og:title", content: "Indicadores — CardioTriagem" }, { property: "og:description", content: "Indicadores da plataforma de priorização de ECGs." }] }),
  component: MetricsPage,
});
