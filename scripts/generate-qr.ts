import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';

const TRACK_ID = 'parco-1';
const TRACK_NAME = 'MONTEREALE';
const DEFAULT_URL = `https://example.org/t/${TRACK_ID}`;
const DEFAULT_OUTPUT = path.join('dist-qr', `qr-${TRACK_ID}.svg`);

function validateHttpUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`URL non valido: "${rawUrl}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Protocollo non supportato ("${parsed.protocol}"). Usa http:// o https://.`);
  }
  return parsed.toString();
}

async function main(): Promise<void> {
  const rawUrl = process.argv[2] ?? DEFAULT_URL;
  const outputArg = process.argv[3] ?? DEFAULT_OUTPUT;

  const targetUrl = validateHttpUrl(rawUrl);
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

  console.log(`QR SVG generato per ${TRACK_NAME} (${TRACK_ID})`);
  console.log(`URL codificato : ${targetUrl}`);
  console.log(`File salvato   : ${outputPath}`);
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
