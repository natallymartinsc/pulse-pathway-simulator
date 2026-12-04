import { createFileRoute } from "@tanstack/react-router";
import { AiPage } from "@/components/ecg/OperationalPages";

export const Route = createFileRoute("/ia")({
  head: () => ({ meta: [{ title: "Análises de IA — CardioTriagem" }, { name: "description", content: "Análises de IA da plataforma de priorização de ECGs." }, { property: "og:title", content: "Análises de IA — CardioTriagem" }, { property: "og:description", content: "Análises de IA da plataforma de priorização de ECGs." }] }),
  component: AiPage,
});
