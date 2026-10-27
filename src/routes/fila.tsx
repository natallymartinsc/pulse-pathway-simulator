import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/ecg/ui-bits";

export const Route = createFileRoute("/fila")({
  head: () => ({ meta: [{ title: "Fila de ECGs — CardioTriagem" }, { name: "description", content: "Fila de ECGs da plataforma de priorização de ECGs." }, { property: "og:title", content: "Fila de ECGs — CardioTriagem" }, { property: "og:description", content: "Fila de ECGs da plataforma de priorização de ECGs." }] }),
  component: () => <PageHeader title="Fila de ECGs" subtitle="Página em construção." />,
});
