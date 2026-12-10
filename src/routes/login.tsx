import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { HeartPulse, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { errorMessage } from "@/lib/api/hooks";
import { login, requestPasswordReset } from "@/lib/auth/actions";
import { safeRedirectTarget } from "@/lib/auth/guards";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>) => ({ redirect: typeof search["redirect"] === "string" ? search["redirect"] : undefined }),
  head: () => ({ meta: [{ title: "Entrar — CardioTriagem" }] }),
  component: LoginPage,
});

function LoginPage() {
  const { redirect } = Route.useSearch();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === "login") {
        await login(email, password);
        setPassword(""); // não manter a senha em memória além do necessário
        await navigate({ href: safeRedirectTarget(redirect), replace: true });
      } else {
        const { message } = await requestPasswordReset(email);
        setInfo(message);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <div className="mb-2 flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground"><HeartPulse className="h-4 w-4" /></div>
            <span className="font-semibold">CardioTriagem</span>
          </div>
          <CardTitle className="text-lg">{mode === "login" ? "Entrar" : "Recuperar senha"}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="email">E-mail</Label>
              <Input id="email" type="email" autoComplete="username" placeholder="nome@ufcspa.edu.br" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            {mode === "login" && (
              <div className="space-y-1.5">
                <Label htmlFor="password">Senha</Label>
                <PasswordInput id="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
            )}
            {error && <p role="alert" className="rounded-md bg-p0/10 p-2 text-sm text-p0">{error}</p>}
            {info && <p role="status" className="rounded-md bg-ok/10 p-2 text-sm text-ok">{info}</p>}
            <Button type="submit" className="w-full" disabled={busy || !email || (mode === "login" && !password)}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {mode === "login" ? "Entrar" : "Enviar instruções"}
            </Button>
            <button type="button" className="w-full text-center text-xs text-primary hover:underline" onClick={() => { setMode(mode === "login" ? "forgot" : "login"); setError(null); setInfo(null); }}>
              {mode === "login" ? "Esqueci minha senha" : "Voltar ao login"}
            </button>
          </form>
          <p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">Ambiente de demonstração com dados fictícios. Não use dados reais de pacientes.</p>
        </CardContent>
      </Card>
    </div>
  );
}
