/**
 * The gateway's own speaker. The public key is the signer id, same as a phone
 * or an agent. Receipts are skipped when the key is unset.
 */
import { p256 } from "@noble/curves/p256";
import { hexToBytes, toHex, type Hex } from "viem";

export type GatewaySigner = {
  signer: string;
  sign(hash: Hex): Hex;
};

export function gatewaySigner(privateKey: string): GatewaySigner {
  const hex = privateKey.startsWith("0x") ? privateKey.slice(2) : privateKey;
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error("GATEWAY_SIGNER_KEY must be 32 bytes");
  const secret = hexToBytes(`0x${hex}`);
  const signer = toHex(p256.getPublicKey(secret, false));
  return {
    signer,
    sign(hash) {
      return toHex(p256.sign(hexToBytes(hash), secret, { prehash: false }).toBytes("compact"));
    },
  };
}

export function gatewaySignerFromEnv(value: string | undefined): GatewaySigner | undefined {
  if (!value) return undefined;
  return gatewaySigner(value);
}
