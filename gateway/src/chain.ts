/**
 * Base reads for the user-op builder. Nonce is the EntryPoint key-0 sequence.
 */
import { ENTRYPOINT_V07 } from "@dealroom/protocol";
import { createPublicClient, http, type Address, type Hex } from "viem";
import { base } from "viem/chains";
import { type ChainReader } from "./user-op";

const NONCE_ABI = [
  {
    type: "function",
    name: "getNonce",
    stateMutability: "view",
    inputs: [
      { name: "sender", type: "address" },
      { name: "key", type: "uint192" },
    ],
    outputs: [{ name: "nonce", type: "uint256" }],
  },
] as const;

export function baseChain(rpcUrl: string): ChainReader {
  const client = createPublicClient({ chain: base, transport: http(rpcUrl) });
  return {
    async code(address: Address): Promise<Hex> {
      return (await client.getCode({ address })) ?? "0x";
    },
    nonce(sender: Address): Promise<bigint> {
      return client.readContract({
        address: ENTRYPOINT_V07,
        abi: NONCE_ABI,
        functionName: "getNonce",
        args: [sender, 0n],
      });
    },
  };
}
