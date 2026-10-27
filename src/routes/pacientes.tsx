import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/ecg/ui-bits";

export const Route = createFileRoute("/pacientes")({
  head: () => ({ meta: [{ title: "Pacientes — CardioTriagem" }, { name: "description", content: "Pacientes da plataforma de priorização de ECGs." }, { property: "og:title", content: "Pacientes — CardioTriagem" }, { property: "og:description", content: "Pacientes da plataforma de priorização de ECGs." }] }),
  component: () => <PageHeader title="Pacientes" subtitle="Página em construção." />,
});
