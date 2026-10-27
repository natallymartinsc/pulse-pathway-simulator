import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/ecg/ui-bits";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [{ title: "Dashboard — CardioTriagem" }, { name: "description", content: "Dashboard da plataforma de priorização de ECGs." }, { property: "og:title", content: "Dashboard — CardioTriagem" }, { property: "og:description", content: "Dashboard da plataforma de priorização de ECGs." }] }),
  component: () => <PageHeader title="Dashboard" subtitle="Página em construção." />,
});
