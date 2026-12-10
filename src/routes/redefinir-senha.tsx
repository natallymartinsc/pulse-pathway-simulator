import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { errorMessage } from "@/lib/api/hooks";
import { resetPassword } from "@/lib/auth/actions";

export const Route = createFileRoute("/redefinir-senha")({
  ssr: false,
  head: () => ({ meta: [{ title: "Redefinir senha — CardioTriagem" }, { name: "referrer", content: "no-referrer" }] }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [status, setStatus] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // O token chega no FRAGMENTO (#token=...), que nunca é enviado ao servidor.
    // Lemos e apagamos da barra de endereço para não ficar no histórico.
    const value = new URLSearchParams(window.location.hash.slice(1)).get("token");
    setToken(value);
    if (value) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) return setError("As senhas não conferem.");
    if (password.length < 12) return setError("A senha precisa de pelo menos 12 caracteres.");
    setStatus("busy");
    setError(null);
    try {
      await resetPassword(token ?? "", password);
      setStatus("done");
    } catch (err) {
      setError(errorMessage(err));
      setStatus("idle");
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-sm">
        <CardHeader><CardTitle className="text-lg">Redefinir senha</CardTitle></CardHeader>
        <CardContent>
          {status === "done" ? (
            <div className="space-y-4 text-sm">
              <p>Senha alterada. Por segurança, todas as sessões abertas foram encerradas.</p>
              <Button asChild className="w-full"><Link to="/login" search={{ redirect: undefined }}>Ir para o login</Link></Button>
            </div>
          ) : !token ? (
            <p className="text-sm text-muted-foreground">Link inválido ou incompleto. Solicite uma nova redefinição na tela de login.</p>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4">
              <div className="space-y-1.5"><Label htmlFor="pw">Nova senha (mín. 12 caracteres)</Label><PasswordInput id="pw" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="pw2">Confirmar nova senha</Label><PasswordInput id="pw2" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div>
              {error && <p role="alert" className="rounded-md bg-p0/10 p-2 text-sm text-p0">{error}</p>}
              <Button type="submit" className="w-full" disabled={status === "busy"}>Salvar nova senha</Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
