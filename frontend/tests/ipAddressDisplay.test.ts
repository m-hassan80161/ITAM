import assert from "node:assert/strict";
import test from "node:test";
import { ipv4AddressesForDisplay } from "../src/lib/ipAddressDisplay.ts";

test("keeps IPv4 addresses and hides IPv6 addresses", () => {
  assert.deepEqual(
    ipv4AddressesForDisplay([
      "192.168.8.104",
      "fd42:b691:a80d:c000:3025:eb49:6018:4c62",
      "fd42:b691:a80d:c000:d406:43e8:e16f:5f69",
      "::1",
    ]),
    ["192.168.8.104"],
  );
});

test("trims input and rejects malformed IPv4 values", () => {
  assert.deepEqual(
    ipv4AddressesForDisplay([" 10.0.0.1 ", "256.1.1.1", "10.0.0", "host.local", ""]),
    ["10.0.0.1"],
  );
});

test("empty or missing address lists remain empty", () => {
  assert.deepEqual(ipv4AddressesForDisplay([]), []);
  assert.deepEqual(ipv4AddressesForDisplay(null), []);
  assert.deepEqual(ipv4AddressesForDisplay(undefined), []);
});
