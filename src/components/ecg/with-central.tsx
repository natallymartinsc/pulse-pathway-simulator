import type { ComponentType } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useCentral, errorMessage } from "@/lib/api/hooks";
import type { CentralSnapshot } from "@/lib/api/types";

export function PageLoading({ label = "Carregando dados…" }: { label?: string }) {
  return <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{label}</div>;
}

export function PageError({ error }: { error: unknown }) {
  return <div className="flex items-center gap-2 rounded-lg border border-p0/30 bg-p0/10 p-4 text-sm text-p0"><AlertTriangle className="h-4 w-4" />{errorMessage(error)}</div>;
}

/**
 * Envolve uma página que usa os dados da central: mostra carregando/erro e
 * entrega `store` já carregado (somente dados da organização do usuário).
 */
export function withCentral(Page: ComponentType<{ store: CentralSnapshot }>) {
  return function CentralPage() {
    const query = useCentral();
    if (query.isPending) return <PageLoading />;
    if (query.isError) return <PageError error={query.error} />;
    return <Page store={query.data} />;
  };
}
