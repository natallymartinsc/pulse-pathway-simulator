import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/** Contrato de envio de e-mail. Na AWS: implementação com Amazon SES, sem mexer em quem usa. */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/**
 * Localmente os e-mails viram arquivos em .data/outbox (fora do git).
 * Não usamos console.log de propósito: o link de redefinição de senha é um
 * segredo e não pode aparecer em log.
 */
export class FileOutboxMailer implements Mailer {
  constructor(private readonly dir: string) {}
  async send(message: MailMessage) {
    await mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, `${Date.now()}-${message.to.replace(/[^a-z0-9@.]/gi, "_")}.txt`);
    await writeFile(file, `Para: ${message.to}\nAssunto: ${message.subject}\n\n${message.text}\n`, { mode: 0o600 });
  }
}

/** Usado nos testes: guarda as mensagens em memória para inspeção. */
export class MemoryMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  async send(message: MailMessage) {
    this.sent.push(message);
  }
}
