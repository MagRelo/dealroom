import assert from "node:assert/strict";
import { test } from "node:test";
import { KERNEL_DOMAIN_VERSION, KERNEL_ECDSA_VALIDATOR } from "@dealroom/protocol";

test("gateway resolves @dealroom/protocol", () => {
  assert.equal(KERNEL_DOMAIN_VERSION, "0.3.1");
  assert.equal(KERNEL_ECDSA_VALIDATOR, "0x845ADb2C711129d4f3966735eD98a9F09fC4cE57");
});
