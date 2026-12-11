import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@/lib/auth/guards";
import { ReportsPage } from "@/components/ecg/OperationalPages";

export const Route = createFileRoute("/_app/laudados")({
  head: () => ({ meta: [{ title: "Exames laudados — CardioTriagem" }, { name: "description", content: "Exames laudados da plataforma de priorização de ECGs." }, { property: "og:title", content: "Exames laudados — CardioTriagem" }, { property: "og:description", content: "Exames laudados da plataforma de priorização de ECGs." }] }),
  beforeLoad: requirePermission("exams:read"),
  component: ReportsPage,
});
