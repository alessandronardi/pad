import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import {
  formatSecret,
  generateSecret,
  isValidSecret,
  normalizeSecret,
} from '../src/lib/crypto.ts';

const TRACK_ID = 'parco-1';
const TRACK_NAME = 'MONTEREALE';
const DEFAULT_URL = `https://example.org/t/${TRACK_ID}`;
const DEFAULT_OUTPUT = path.join('dist-qr', `qr-${TRACK_ID}.svg`);

interface CliOptions {
  rawUrl: string;
  outputArg: string;
  rawToken?: string;
}

function parseArgs(argv: string[]): CliOptions {
  const positional: string[] = [];
  let rawToken: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--token') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Opzione --token richiede un valore Base32 di 20 caratteri.');
      }
      rawToken = next;
      i++;
    } else if (arg.startsWith('--token=')) {
      rawToken = arg.slice('--token='.length);
    } else if (arg.startsWith('--')) {
      throw new Error(`Opzione sconosciuta: "${arg}"`);
    } else {
      positional.push(arg);
    }
  }

  return {
    rawUrl: positional[0] ?? DEFAULT_URL,
    outputArg: positional[1] ?? DEFAULT_OUTPUT,
    rawToken,
  };
}

function resolveToken(cliToken?: string): string {
  const candidate = cliToken ?? process.env.PAL_QR_TOKEN;
  if (candidate && candidate.trim() !== '') {
    if (!isValidSecret(candidate)) {
      throw new Error(
        'Token QR non valido: deve contenere 20 caratteri Base32 (alfabeto ABCDEFGHJKLMNPQRSTUVWXYZ23456789, spazi/trattini opzionali).'
      );
    }
    return normalizeSecret(candidate);
  }
  return generateSecret();
}

function buildQrUrl(rawUrl: string, normalizedToken: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`URL non valido: "${rawUrl}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Protocollo non supportato ("${parsed.protocol}"). Usa http:// o https://.`);
  }
  parsed.hash = `qr=${normalizedToken}`;
  return parsed.toString();
}

async function main(): Promise<void> {
  const { rawUrl, outputArg, rawToken } = parseArgs(process.argv.slice(2));
  const normalizedToken = resolveToken(rawToken);
  const formattedToken = formatSecret(normalizedToken);
  const sha256Hex = crypto
    .createHash('sha256')
    .update(normalizedToken, 'utf8')
    .digest('hex');

  const targetUrl = buildQrUrl(rawUrl, normalizedToken);
  const outputPath = path.resolve(outputArg);

  const svg = await QRCode.toString(targetUrl, {
    type: 'svg',
    errorCorrectionLevel: 'H',
    margin: 4,
    color: {
      dark: '#000000',
      light: '#ffffff',
    },
  });

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, svg, 'utf8');

  const updateSql = `UPDATE public.tracks SET qr_token_hash = decode('${sha256Hex}', 'hex') WHERE id = '${TRACK_ID}';`;

  console.log(`QR SVG generato per ${TRACK_NAME} (${TRACK_ID})`);
  console.log(`URL codificato : ${targetUrl}`);
  console.log(`Token QR       : ${formattedToken}`);
  console.log(`File salvato   : ${outputPath}`);
  console.log('');
  console.log('Esegui questo comando SQL in Supabase per attivare il token:');
  console.log(updateSql);
  console.log('');
  console.log('Linee guida per la stampa:');
  console.log('- Dimensione consigliata del solo QR: 10-12 cm per lato su foglio A4 o A3.');
  console.log('- Mantieni il bordo bianco (quiet zone) intorno al QR e stampa in nero pieno su sfondo bianco.');
  console.log('- Correzione errori H (30%): plastifica o usa supporto resistente alle intemperie.');
  console.log('- Verifica sempre la scansione con almeno due telefoni prima del fissaggio definitivo.');
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Errore generazione QR: ${message}`);
  process.exit(1);
});
