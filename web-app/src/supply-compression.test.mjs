import test from "node:test";
import assert from "node:assert/strict";
import { compressSupplyArt, supplyArtKiB } from "./supply-compression.js";
import { newPool } from "./supply-model.js";

test("pool titles default to text without an image", () => {
  assert.equal(newPool().definition.art.titleImage, "");
});

test("over-budget title retries and only returns compressed WebP", async () => {
  const qualities = [];
  const canvas = { toBlob(done, type, quality) {
    qualities.push(quality);
    done({ type, size: supplyArtKiB.titleImage * 1024 + (qualities.length === 1 ? 1 : 0) });
  }};
  const result = await compressSupplyArt(canvas, "titleImage");
  assert.equal(result.size, 64 * 1024);
  assert.equal(result.type, "image/webp");
  assert.ok(qualities[1] < qualities[0]);
});

test("a browser without WebP output does not silently upload its PNG", async () => {
  const canvas = { toBlob(done) { done({ type: "image/png", size: 12 }); } };
  await assert.rejects(compressSupplyArt(canvas, "hero"), /WebP/);
});
