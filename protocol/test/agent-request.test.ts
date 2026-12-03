import assert from "node:assert/strict";
import { test } from "node:test";
import { p256 } from "@noble/curves/p256";
import { toHex } from "viem";
import { agentRequestMessage, agentRequestSigValid, sha256Hex, signAgentRequest } from "../src/index";

const request = {
  timestamp: "1700000000",
  nonce: "ab".repeat(16),
  method: "POST",
  path: "/groups/grp_0123456789abcdef/rooms/main/messages",
  body: '{"v":1}',
};

test("the agent request string is the five lines and the empty-body hash", () => {
  assert.equal(sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(
    agentRequestMessage(request),
    ["1700000000", "ab".repeat(16), "POST", request.path, sha256Hex(request.body)].join("\n"),
  );
  assert.equal(agentRequestMessage({ ...request, method: "post" }).split("\n")[2], "POST");
});

test("a P-256 signature of the request string verifies, and a changed body does not", () => {
  const secret = p256.utils.randomPrivateKey();
  const signer = toHex(p256.getPublicKey(secret, false));
  const signature = signAgentRequest(secret, request);
  assert.equal(agentRequestSigValid({ ...request, signature, signer }), true);
  assert.equal(agentRequestSigValid({ ...request, body: "", signature, signer }), false);
});
