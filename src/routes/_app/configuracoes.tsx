import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@/lib/auth/guards";
import { SettingsPage } from "@/components/ecg/OperationalPages";

export const Route = createFileRoute("/_app/configuracoes")({
  head: () => ({ meta: [{ title: "Configurações — CardioTriagem" }, { name: "description", content: "Configurações da plataforma de priorização de ECGs." }, { property: "og:title", content: "Configurações — CardioTriagem" }, { property: "og:description", content: "Configurações da plataforma de priorização de ECGs." }] }),
  beforeLoad: requirePermission("settings:read"),
  component: SettingsPage,
});
