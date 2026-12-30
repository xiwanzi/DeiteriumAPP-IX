export const supplyArtKiB = { hero: 160, rail: 20, titleImage: 64, detail: 48, fallback: 128 };

function encode(canvas, quality) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob?.type === "image/webp") resolve(blob);
    else reject(new Error("当前浏览器无法压缩为 WebP，请使用新版 Chrome 或 Edge。"));
  }, "image/webp", quality));
}

// Compress the composed canvas locally, including its alpha channel. Never upload the original.
export async function compressSupplyArt(canvas, role) {
  const maxBytes = supplyArtKiB[role] * 1024;
  for (const scale of [1, .875, .75, .625]) {
    let source = canvas;
    if (scale !== 1) {
      source = document.createElement("canvas");
      source.width = Math.round(canvas.width * scale);
      source.height = Math.round(canvas.height * scale);
      const ctx = source.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(canvas, 0, 0, source.width, source.height);
    }
    const qualities = role === "titleImage" ? [.92, .86, .8] : [.84, .79, .73];
    for (const quality of qualities) {
      const blob = await encode(source, quality);
      if (blob.size > 0 && blob.size <= maxBytes) return blob;
    }
  }
  throw new Error(`压缩后仍超过 ${supplyArtKiB[role]} KiB，未上传。请降低画面复杂度。`);
}
