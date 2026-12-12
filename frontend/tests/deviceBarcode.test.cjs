const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const JsBarcode = require("jsbarcode");
const zxing = require("@zxing/library");

const source = fs.readFileSync(require.resolve("../src/lib/deviceBarcode.ts"), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const context = { exports: {} };
vm.runInNewContext(javascript, context);
const { deviceBarcode, deviceIdFromBarcode, shortDeviceBarcode, isShortDeviceBarcode } = context.exports;

test("short device codes are canonical and retain at least six digits", () => {
  assert.equal(shortDeviceBarcode(1), "DEV-000001");
  assert.equal(shortDeviceBarcode(1000000), "DEV-1000000");
  assert.equal(shortDeviceBarcode(2147483647), "DEV-2147483647");
  for (const value of [0, -1, 1.5, 2147483648, undefined]) {
    assert.equal(shortDeviceBarcode(value), null);
  }
  assert.equal(isShortDeviceBarcode(" dev-000001 "), true);
  for (const value of ["DEV-000000", "DEV-0000001", "DEV-1", "DEV-2147483648"]) {
    assert.equal(isShortDeviceBarcode(value), false);
  }
});

test("device barcode round trips UUIDs and rejects invalid values", () => {
  for (const id of [
    "00000000-0000-0000-0000-000000000000",
    "ffffffff-ffff-ffff-ffff-ffffffffffff",
    "b573485e-7e53-4295-b58c-35aef84d6425",
  ]) {
    const barcode = deviceBarcode(id);
    assert.equal(barcode.length, 27);
    assert.equal(deviceIdFromBarcode(barcode), id);
    assert.equal(deviceIdFromBarcode(barcode.toLowerCase()), id);
  }
  assert.equal(deviceBarcode("invalid"), null);
  assert.equal(deviceIdFromBarcode("AST-123"), null);
  assert.equal(deviceIdFromBarcode("DVZZZZZZZZZZZZZZZZZZZZZZZZZ"), null);
});

test("generated CODE128 can be decoded by the existing ZXing reader", () => {
  const id = "b573485e-7e53-4295-b58c-35aef84d6425";
  for (const value of [deviceBarcode(id), shortDeviceBarcode(1)]) {
    const result = {};
    JsBarcode(result, value, { format: "CODE128" }).render();
    const bits = `0000000000${result.encodings.map((part) => part.data).join("")}0000000000`;
    const width = bits.length * 2;
    const height = 80;
    const pixels = new Int32Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        pixels[y * width + x] = bits[Math.floor(x / 2)] === "1" ? 0xff000000 : 0xffffffff;
      }
    }
    const source = new zxing.RGBLuminanceSource(pixels, width, height);
    const bitmap = new zxing.BinaryBitmap(new zxing.HybridBinarizer(source));
    const decoded = new zxing.Code128Reader().decode(bitmap).getText();
    assert.equal(decoded, value);
    if (value.startsWith("DV")) assert.equal(deviceIdFromBarcode(decoded), id);
    else assert.equal(isShortDeviceBarcode(decoded), true);
  }
});
