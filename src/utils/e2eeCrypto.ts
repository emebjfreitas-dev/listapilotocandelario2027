const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();
const PBKDF2_ITERATIONS = 250_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

export interface EncryptedEnvelope {
  v: 1;
  alg: 'AES-GCM-PBKDF2-SHA256';
  kdfIter: number;
  salt: string;
  iv: string;
  ct: string;
}

function toStrictArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(
  passphraseOrSecret: string,
  salt: Uint8Array,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    toStrictArrayBuffer(TEXT_ENCODER.encode(passphraseOrSecret)),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toStrictArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

export async function encryptEndToEnd(
  payload: unknown,
  secretKey: string,
  aadContext?: string
): Promise<EncryptedEnvelope> {
  if (!secretKey || secretKey.trim().length < 8) {
    throw new Error('A chave de criptografia ponta a ponta deve ter pelo menos 8 caracteres.');
  }
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API indisponível neste ambiente.');
  }

  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const aesKey = await deriveAesKey(secretKey, salt, ['encrypt']);
  const plaintext = toStrictArrayBuffer(TEXT_ENCODER.encode(JSON.stringify(payload)));
  const ivBuffer = toStrictArrayBuffer(iv);

  const params: AesGcmParams = aadContext
    ? { name: 'AES-GCM', iv: ivBuffer, additionalData: toStrictArrayBuffer(TEXT_ENCODER.encode(aadContext)) }
    : { name: 'AES-GCM', iv: ivBuffer };

  const cipherBuffer = await crypto.subtle.encrypt(params, aesKey, plaintext);

  return {
    v: 1,
    alg: 'AES-GCM-PBKDF2-SHA256',
    kdfIter: PBKDF2_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ct: toBase64(new Uint8Array(cipherBuffer)),
  };
}

export async function decryptEndToEnd<T = unknown>(
  envelope: EncryptedEnvelope,
  secretKey: string,
  aadContext?: string
): Promise<T> {
  if (envelope?.v !== 1 || envelope?.alg !== 'AES-GCM-PBKDF2-SHA256') {
    throw new Error('Formato de envelope E2EE inválido ou não suportado.');
  }
  if (!secretKey) {
    throw new Error('Chave de descriptografia ausente.');
  }
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API indisponível neste ambiente.');
  }

  const salt = fromBase64(envelope.salt);
  const iv = fromBase64(envelope.iv);
  const ct = fromBase64(envelope.ct);
  const aesKey = await deriveAesKey(secretKey, salt, ['decrypt']);
  const ivBuffer = toStrictArrayBuffer(iv);

  const params: AesGcmParams = aadContext
    ? { name: 'AES-GCM', iv: ivBuffer, additionalData: toStrictArrayBuffer(TEXT_ENCODER.encode(aadContext)) }
    : { name: 'AES-GCM', iv: ivBuffer };

  const plainBuffer = await crypto.subtle.decrypt(params, aesKey, toStrictArrayBuffer(ct));

  return JSON.parse(TEXT_DECODER.decode(plainBuffer)) as T;
}

export function generateClientKey(byteLength = 32): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return toBase64(bytes);
}
