import {
  encryptEndToEnd,
  decryptEndToEnd,
  type EncryptedEnvelope,
} from './e2eeCrypto';

export interface E2eeBackupWrapper {
  e2ee: true;
  envelope: EncryptedEnvelope;
}

export function isE2eeBackupWrapper(value: unknown): value is E2eeBackupWrapper {
  if (!value || typeof value !== 'object') return false;
  const obj = value as { e2ee?: unknown; envelope?: unknown };
  return obj.e2ee === true && Boolean(obj.envelope && typeof obj.envelope === 'object');
}

export async function wrapBackupPayloadIfProtected<T>(
  payload: T,
  secretKey?: string,
  aadContext?: string
): Promise<T | E2eeBackupWrapper> {
  const key = (secretKey || '').trim();
  if (!key) {
    return payload;
  }
  const envelope = await encryptEndToEnd(payload, key, aadContext);
  return {
    e2ee: true,
    envelope,
  };
}

export async function unwrapBackupPayloadIfEncrypted<T>(
  rawData: unknown,
  secretKey?: string,
  aadContext?: string
): Promise<T> {
  if (!isE2eeBackupWrapper(rawData)) {
    return rawData as T;
  }
  const key = (secretKey || '').trim();
  if (!key) {
    throw new Error(
      'Este backup está protegido com criptografia ponta a ponta (E2EE). Informe a chave secreta da sessão para descriptografar.'
    );
  }
  return decryptEndToEnd<T>(rawData.envelope, key, aadContext);
}
