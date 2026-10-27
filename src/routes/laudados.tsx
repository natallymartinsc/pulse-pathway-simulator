import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/ecg/ui-bits";

export const Route = createFileRoute("/laudados")({
  head: () => ({ meta: [{ title: "Exames laudados — CardioTriagem" }, { name: "description", content: "Exames laudados da plataforma de priorização de ECGs." }, { property: "og:title", content: "Exames laudados — CardioTriagem" }, { property: "og:description", content: "Exames laudados da plataforma de priorização de ECGs." }] }),
  component: () => <PageHeader title="Exames laudados" subtitle="Página em construção." />,
});
