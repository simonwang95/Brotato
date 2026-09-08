import { readImageDimensions } from "../imageValidation.js";

export function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result));
    reader.addEventListener("error", () => reject(reader.error));
    reader.readAsDataURL(file);
  });
}


export const OCR_ACCEPTED_FILE_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const OCR_MAX_FILE_BYTES = 25 * 1024 * 1024;
// Vercel Functions 请求体上限 4.5 MB，data URL 限制在 4 MB 以内留出 JSON 开销余量。
export const OCR_MAX_DATA_URL_CHARS = 4 * 1024 * 1024;
// 与服务端 OCR_MAX_IMAGE_DIMENSION 保持一致。
export const OCR_MAX_IMAGE_DIMENSION = 12000;
export const OCR_MAX_IMAGE_PIXELS = 20_000_000;

export function fileLooksLikeAcceptedImage(file) {
  if (OCR_ACCEPTED_FILE_TYPES.includes(file.type)) return true;
  return /\.(png|jpe?g|webp)$/i.test(file.name || "");
}

export function loadImageFromDataUrl(dataUrl) {
  return new Promise((resolveImage, rejectImage) => {
    const image = new Image();
    image.addEventListener("load", () => resolveImage(image));
    image.addEventListener("error", () => rejectImage(new Error("无法读取图片。")));
    image.src = dataUrl;
  });
}

// 裁剪右侧属性面板区域并压缩，限制上传体积。
// 横向截图（含 16:9、4:3、超宽屏，宽高比 >1.2）只保留右侧 40% 区域，
// 与隐私说明一致；竖版/方形图片视为已裁剪到面板，不再裁剪。
export async function prepareScreenshot(file) {
  const subtype = file.type === "image/jpeg"
    ? "jpeg"
    : file.type === "image/webp"
      ? "webp"
      : /\.webp$/i.test(file.name || "")
        ? "webp"
        : /\.jpe?g$/i.test(file.name || "")
          ? "jpeg"
          : "png";
  const inspectedDimensions = readImageDimensions(new Uint8Array(await file.arrayBuffer()), subtype);
  if (!inspectedDimensions) throw new Error("图片内容损坏或与声明格式不符。");
  if (
    inspectedDimensions.width > OCR_MAX_IMAGE_DIMENSION ||
    inspectedDimensions.height > OCR_MAX_IMAGE_DIMENSION ||
    inspectedDimensions.width * inspectedDimensions.height > OCR_MAX_IMAGE_PIXELS
  ) {
    throw new Error("图片像素尺寸过大，请裁剪后再上传。");
  }

  const originalDataUrl = await fileToDataUrl(file);
  const image = await loadImageFromDataUrl(originalDataUrl);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) throw new Error("无法读取图片尺寸。");
  if (width > OCR_MAX_IMAGE_DIMENSION || height > OCR_MAX_IMAGE_DIMENSION) {
    throw new Error("图片尺寸过大，请裁剪后再上传。");
  }
  if (width * height > OCR_MAX_IMAGE_PIXELS) {
    throw new Error("图片像素尺寸过大，请裁剪后再上传。");
  }

  const isLandscape = width / height > 1.2;
  const sourceWidth = isLandscape ? Math.round(width * 0.4) : width;
  const sourceX = isLandscape ? width - sourceWidth : 0;
  const cropped = isLandscape;

  // 逐级降低分辨率和 JPEG 质量，直到 data URL 进入上限。
  const stages = [
    { maxDim: 1600, quality: 0.85 },
    { maxDim: 1120, quality: 0.8 },
    { maxDim: 784, quality: 0.75 },
    { maxDim: 512, quality: 0.6 },
  ];
  let canvasFailed = false;
  for (const { maxDim, quality } of stages) {
    try {
      const scale = Math.min(1, maxDim / Math.max(sourceWidth, height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext("2d");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, sourceX, 0, sourceWidth, height, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      if (dataUrl.length <= OCR_MAX_DATA_URL_CHARS) {
        return { dataUrl, cropped };
      }
    } catch {
      canvasFailed = true;
      break;
    }
  }

  if (canvasFailed) {
    // 画布处理失败：横向图片未裁剪不能发送（隐私承诺），直接拒绝；
    // 竖版图片（视为已裁剪）在上限内可退回原图。
    if (isLandscape) throw new Error("图片处理失败，请手动裁剪到属性面板区域后重试。");
    if (originalDataUrl.length <= OCR_MAX_DATA_URL_CHARS) {
      return { dataUrl: originalDataUrl, cropped: false };
    }
    throw new Error("图片过大，请裁剪或压缩后再上传。");
  }

  // 各阶段都成功但仍超限
  if (isLandscape) throw new Error("图片压缩后仍过大，请手动裁剪到属性面板区域后重试。");
  if (originalDataUrl.length <= OCR_MAX_DATA_URL_CHARS) {
    return { dataUrl: originalDataUrl, cropped: false };
  }
  throw new Error("图片过大，请裁剪或压缩后再上传。");
}

