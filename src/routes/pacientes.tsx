import { createFileRoute } from "@tanstack/react-router";
import { PatientsPage } from "@/components/ecg/OperationalPages";

export const Route = createFileRoute("/pacientes")({
  head: () => ({ meta: [{ title: "Pacientes — CardioTriagem" }, { name: "description", content: "Pacientes da plataforma de priorização de ECGs." }, { property: "og:title", content: "Pacientes — CardioTriagem" }, { property: "og:description", content: "Pacientes da plataforma de priorização de ECGs." }] }),
  component: PatientsPage,
});
