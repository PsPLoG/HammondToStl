const MASK_SIZE = 96;
const DEFAULT_COLOR = '#e4aa48';

export function artworkColor(value) {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value : DEFAULT_COLOR;
}

export function fitArtwork(artwork, preset) {
  const aspect = artwork.rows.length / artwork.rows[0].length;
  const maxWidth = Math.min(preset.w - 2, (preset.l - 2) / aspect);
  const width = Math.min(maxWidth, Math.max(1, artwork.width));
  const limitX = (preset.w - width) / 2 - 1;
  const limitZ = (preset.l - width * aspect) / 2 - 1;
  return {
    ...artwork,
    width,
    u: Math.max(-limitX, Math.min(limitX, artwork.u)),
    v: Math.max(-limitZ, Math.min(limitZ, artwork.v)),
  };
}

export function sanitizeArtwork(raw, preset) {
  const rows = raw?.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > MASK_SIZE ||
      !rows.every(row => typeof row === 'string' && /^[01]{1,96}$/.test(row) && row.length === rows[0].length) ||
      !rows.some(row => row.includes('1'))) return null;
  return fitArtwork({
    rows,
    width: Number(raw.width) || 30,
    u: Number(raw.u) || 0,
    v: Number(raw.v) || 0,
    relief: Math.min(2, Math.max(0.2, Number(raw.relief) || 0.6)),
    color: artworkColor(raw.color),
  }, preset);
}

// Transparent images use their alpha silhouette. For opaque images, light
// backgrounds drop out and the remaining pixels use the chosen print color.
export function imageMask({ data, width, height }) {
  let transparent = false;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 128) {
      transparent = true;
      break;
    }
  }
  const rows = [];
  let left = width, right = -1, top = height, bottom = -1;
  for (let y = 0; y < height; y += 1) {
    let row = '';
    for (let x = 0; x < width; x += 1) {
      const i = 4 * (y * width + x);
      const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      const filled = transparent ? data[i + 3] >= 128 : luma < 225;
      row += filled ? '1' : '0';
      if (filled) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = y;
      }
    }
    rows.push(row);
  }
  return rows.slice(top, bottom + 1).map(row => row.slice(left, right + 1));
}

export async function readArtwork(file, preset) {
  if (!/\.(png|jpe?g|webp|svg)$/i.test(file.name) || file.size > 10 * 1024 * 1024) {
    throw new Error('10 MB 이하의 PNG, JPG, WebP 또는 SVG를 선택하세요.');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = MASK_SIZE / Math.max(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const rows = imageMask(context.getImageData(0, 0, canvas.width, canvas.height));
    const artwork = sanitizeArtwork({ rows, width: Math.min(30, preset.w * 0.6) }, preset);
    if (!artwork) throw new Error('이미지에서 인쇄할 도형을 찾지 못했습니다.');
    return artwork;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function artworkRuns(artwork) {
  const pixel = artwork.width / artwork.rows[0].length;
  const left = artwork.u - artwork.width / 2;
  const top = artwork.v - artwork.rows.length * pixel / 2;
  return artwork.rows.flatMap((row, y) => [...row.matchAll(/1+/g)].map(run => ({
    x: left + run.index * pixel, y: top + y * pixel, width: run[0].length * pixel, height: pixel,
  })));
}
