import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldX } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/acesso-negado")({
  head: () => ({ meta: [{ title: "Acesso negado — CardioTriagem" }] }),
  component: AccessDenied,
});

function AccessDenied() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <ShieldX className="mx-auto h-12 w-12 text-p0" />
        <h1 className="mt-4 text-xl font-semibold">Acesso negado</h1>
        <p className="mt-2 text-sm text-muted-foreground">Seu perfil não tem permissão para acessar esta área. Se precisar dela, solicite ao administrador da sua organização.</p>
        <Button asChild className="mt-6"><Link to="/">Voltar ao início</Link></Button>
      </div>
    </div>
  );
}
