import assert from "node:assert/strict";
import { test } from "node:test";
import { isBlockedAddress, pinnedLookup, publicEndpointUrl, resolvePublicEndpoint } from "../../src/endpoint-url";

const allow = async () => ["203.0.113.10"];

test("public https urls pass and private or non-https urls do not", async () => {
  assert.equal(await publicEndpointUrl("https://agent.example/hook", allow), "https://agent.example/hook");
  assert.equal(await publicEndpointUrl("https://203.0.113.10/hook", allow), "https://203.0.113.10/hook");
  assert.equal(await publicEndpointUrl("http://agent.example/hook", allow), null);
  assert.equal(await publicEndpointUrl("https://user:pw@agent.example/hook", allow), null);
  assert.equal(await publicEndpointUrl("https://localhost/hook", allow), null);
  assert.equal(await publicEndpointUrl("https://agent.local/hook", allow), null);
  assert.equal(await publicEndpointUrl("https://127.0.0.1/hook", allow), null);
  assert.equal(await publicEndpointUrl("https://10.1.2.3/hook", allow), null);
  assert.equal(await publicEndpointUrl("https://192.168.1.1/hook", allow), null);
  assert.equal(await publicEndpointUrl("https://[::1]/hook", allow), null);
});

test("unspecified, mapped, shared, benchmark, and multicast addresses are blocked", async () => {
  const blocked = [
    "::",
    "0:0:0:0:0:0:0:0",
    "::ffff:7f00:1",
    "::ffff:127.0.0.1",
    "0:0:0:0:0:ffff:7f00:1",
    "::7f00:1",
    "2002:7f00:1::",
    "64:ff9b::7f00:1",
    "100.64.0.1",
    "100.127.255.255",
    "198.18.0.1",
    "198.19.255.1",
    "224.0.0.1",
    "239.255.255.255",
    "ff02::1",
    "ff00::",
  ];
  for (const address of blocked) {
    assert.equal(isBlockedAddress(address), true, address);
    const host = address.includes(":") ? `[${address}]` : address;
    assert.equal(await publicEndpointUrl(`https://${host}/hook`, allow), null, address);
  }
  assert.equal(isBlockedAddress("100.63.255.255"), false);
  assert.equal(isBlockedAddress("100.128.0.1"), false);
  assert.equal(isBlockedAddress("198.17.255.255"), false);
  assert.equal(isBlockedAddress("198.20.0.1"), false);
  assert.equal(isBlockedAddress("223.255.255.255"), false);
  assert.equal(isBlockedAddress("1.1.1.1"), false);
  assert.equal(isBlockedAddress("2001:4860:4860::8888"), false);
});

test("one private answer blocks the name, and delivery reuses the checked addresses", async () => {
  assert.equal(await publicEndpointUrl("https://agent.example/hook", async () => ["203.0.113.10", "127.0.0.1"]), null);
  assert.equal(await publicEndpointUrl("https://agent.example/hook", async () => ["::ffff:7f00:1"]), null);
  const endpoint = await resolvePublicEndpoint("https://agent.example/hook", async () => ["203.0.113.10", "2606:4700:4700::1111"]);
  assert.deepEqual(endpoint?.addresses, ["203.0.113.10", "2606:4700:4700::1111"]);
  const looked = await new Promise<{ address: string; family: number }[]>((resolve, reject) => {
    pinnedLookup(endpoint?.addresses ?? [])("rebound.example", { all: true }, (error, addresses) => {
      if (error || !Array.isArray(addresses)) reject(error ?? new Error("expected every address"));
      else resolve(addresses);
    });
  });
  assert.deepEqual(looked, [
    { address: "203.0.113.10", family: 4 },
    { address: "2606:4700:4700::1111", family: 6 },
  ]);
});
