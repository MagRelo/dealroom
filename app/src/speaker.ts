import {
  generateSpeakerSecret,
  signEnvelope as protocolSignEnvelope,
  speakerIdFromSecret,
  type SignEnvelopeInput,
} from '@dealroom/protocol/envelope';
import * as SecureStore from 'expo-secure-store';

const STORE_KEY = 'dr.speaker.secret';
const SECRET_HEX = /^(?:0x)?[0-9a-fA-F]{64}$/;
const STORE_OPTIONS = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

export type Speaker = {
  id: string;
  signEnvelope: (input: SignEnvelopeInput) => ReturnType<typeof protocolSignEnvelope>;
};

let cached: Promise<Speaker> | null = null;

/** One P-256 key per install. A new install is a new speaker. */
export function getSpeaker(): Promise<Speaker> {
  if (!cached) {
    cached = loadOrCreate().catch((error: unknown) => {
      cached = null;
      throw error;
    });
  }
  return cached;
}

async function loadOrCreate(): Promise<Speaker> {
  const stored = parseSecret(await SecureStore.getItemAsync(STORE_KEY));
  const secret = stored ?? generateSpeakerSecret();
  if (!stored) {
    await SecureStore.setItemAsync(STORE_KEY, bytesToHex(secret), STORE_OPTIONS);
  }
  const id = speakerIdFromSecret(secret);
  return {
    id,
    signEnvelope: (input) => protocolSignEnvelope(input, secret),
  };
}

function parseSecret(value: string | null): Uint8Array | null {
  if (!value || !SECRET_HEX.test(value)) return null;
  return hexToBytes(value);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const raw = hex.startsWith('0x') || hex.startsWith('0X') ? hex.slice(2) : hex;
  const out = new Uint8Array(raw.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(raw.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
