import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@/lib/auth/guards";
import { AiPage } from "@/components/ecg/OperationalPages";

export const Route = createFileRoute("/_app/ia")({
  head: () => ({ meta: [{ title: "Análises de IA — CardioTriagem" }, { name: "description", content: "Análises de IA da plataforma de priorização de ECGs." }, { property: "og:title", content: "Análises de IA — CardioTriagem" }, { property: "og:description", content: "Análises de IA da plataforma de priorização de ECGs." }] }),
  beforeLoad: requirePermission("exams:read"),
  component: AiPage,
});
