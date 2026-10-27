import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/ecg/ui-bits";

export const Route = createFileRoute("/ecg/$id")({
  head: () => ({ meta: [{ title: "Visualização de ECG — CardioTriagem" }, { name: "description", content: "Visualização de ECG da plataforma de priorização de ECGs." }, { property: "og:title", content: "Visualização de ECG — CardioTriagem" }, { property: "og:description", content: "Visualização de ECG da plataforma de priorização de ECGs." }] }),
  component: () => <PageHeader title="Visualização de ECG" subtitle="Página em construção." />,
});
