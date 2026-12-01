import fs from 'fs';
import path from 'path';
import net from 'net';
import tls from 'tls';
import crypto from 'crypto';
import { config } from '../config';

export interface GeneratedAccountEmailResult {
  username: string;
  email: string;
  full_name: string;
  role: string;
  generated_password: string;
  email_status: 'sent_smtp' | 'queued_local';
  email_note: string;
}

export function generateStrongPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const specials = '!@#$%&*()-_=+[]?';
  const all = upper + lower + digits + specials;

  const pick = (charset: string) => charset[crypto.randomInt(0, charset.length)];
  const chars = [
    pick(upper),
    pick(upper),
    pick(lower),
    pick(lower),
    pick(digits),
    pick(digits),
    pick(specials),
    pick(specials),
  ];

  while (chars.length < Math.max(12, length)) {
    chars.push(pick(all));
  }

  // Fisher-Yates shuffle with crypto.randomInt
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

async function sendViaRawSmtp(params: {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
  to: string;
  subject: string;
  body: string;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = params.secure
      ? tls.connect({ host: params.host, port: params.port, rejectUnauthorized: false })
      : net.connect({ host: params.host, port: params.port });

    socket.setTimeout(8000);
    let buffer = '';
    const queue: Array<() => void> = [];
    let settled = false;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve();
    };

    const sendLine = (line: string) => {
      socket.write(`${line}\r\n`);
    };

    const commands: string[] = [`EHLO stocgest.local`];
    if (params.user && params.pass) {
      commands.push('AUTH LOGIN');
      commands.push(Buffer.from(params.user).toString('base64'));
      commands.push(Buffer.from(params.pass).toString('base64'));
    }
    commands.push(`MAIL FROM:<${params.from}>`);
    commands.push(`RCPT TO:<${params.to}>`);
    commands.push('DATA');
    commands.push(
      [
        `From: StocGest <${params.from}>`,
        `To: <${params.to}>`,
        `Subject: =?UTF-8?B?${Buffer.from(params.subject).toString('base64')}?=`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        '',
        params.body.replace(/\r?\n/g, '\r\n'),
        '.',
      ].join('\r\n')
    );
    commands.push('QUIT');

    let stepIdx = 0;

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (!buffer.endsWith('\r\n')) return;
      const lines = buffer.trim().split('\r\n');
      const lastLine = lines[lines.length - 1] || '';
      // Wait if multiline SMTP response (e.g. 250-...)
      if (lastLine.length >= 4 && lastLine[3] === '-') return;
      buffer = '';

      const code = Number(lastLine.slice(0, 3));
      if (Number.isNaN(code) || code >= 400) {
        finish(new Error(`SMTP error: ${lastLine}`));
        return;
      }

      if (stepIdx < commands.length) {
        const nextCmd = commands[stepIdx++];
        sendLine(nextCmd);
      } else {
        finish();
      }
    });

    socket.on('timeout', () => finish(new Error('SMTP timeout')));
    socket.on('error', (err) => finish(err));
    void queue;
  });
}

export async function dispatchAccountWelcomeEmail(params: {
  institutionName: string;
  fullName: string;
  username: string;
  email: string;
  roleLabel: string;
  generatedPassword: string;
}): Promise<{ status: 'sent_smtp' | 'queued_local'; note: string }> {
  const subject = `[StocGest] Cont creat · ${params.institutionName}`;
  const body = [
    `Bună ziua, ${params.fullName},`,
    '',
    `A fost creat contul dumneavoastră pe platforma on-premises StocGest (${params.institutionName}).`,
    '',
    `Rol atribuit: ${params.roleLabel}`,
    `Utilizator: ${params.username}`,
    `Parolă temporară generată automat: ${params.generatedPassword}`,
    '',
    'La prima autentificare vi se va solicita schimbarea parolei cu o parolă personală puternică (minim 12 caractere).',
    '',
    'Mesaj generat automat de StocGest On-Premises.',
  ].join('\n');

  // Persist audit copy in local on-premises outbox folder
  const outboxDir = path.join(config.dataDir, 'outbox-emails');
  if (!fs.existsSync(outboxDir)) {
    fs.mkdirSync(outboxDir, { recursive: true });
  }
  const safeUser = params.username.replace(/[^a-zA-Z0-9._-]/g, '_');
  const fileName = `${new Date().toISOString().replace(/[:.]/g, '-')}_${safeUser}.txt`;
  const filePath = path.join(outboxDir, fileName);

  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpSecure = process.env.SMTP_SECURE === 'true' || smtpPort === 465;
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const smtpFrom = process.env.SMTP_FROM?.trim() || smtpUser || 'no-reply@stocgest.local';

  let status: 'sent_smtp' | 'queued_local' = 'queued_local';
  let note = `Salvat în outbox local (${fileName}) · configurați SMTP_HOST în .env pentru livrare directă`;

  if (smtpHost) {
    try {
      await sendViaRawSmtp({
        host: smtpHost,
        port: smtpPort,
        secure: smtpSecure,
        user: smtpUser,
        pass: smtpPass,
        from: smtpFrom,
        to: params.email,
        subject,
        body,
      });
      status = 'sent_smtp';
      note = `Email expediat prin SMTP (${smtpHost}) către ${params.email}`;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'eroare SMTP';
      note = `SMTP indisponibil (${msg}) · email salvat în outbox local (${fileName})`;
    }
  }

  fs.writeFileSync(
    filePath,
    `To: ${params.email}\nSubject: ${subject}\nStatus: ${status}\nDate: ${new Date().toISOString()}\n\n${body}\n`,
    'utf8'
  );

  return { status, note };
}
