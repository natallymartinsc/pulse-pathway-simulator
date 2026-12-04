import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/components/ecg/OperationalPages";

export const Route = createFileRoute("/configuracoes")({
  head: () => ({ meta: [{ title: "Configurações — CardioTriagem" }, { name: "description", content: "Configurações da plataforma de priorização de ECGs." }, { property: "og:title", content: "Configurações — CardioTriagem" }, { property: "og:description", content: "Configurações da plataforma de priorização de ECGs." }] }),
  component: SettingsPage,
});
