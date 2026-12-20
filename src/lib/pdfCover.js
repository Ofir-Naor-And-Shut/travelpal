import { objectUrlFor } from './docs.js';
import { print } from './pdfTheme.js';

function loadPhoto(url) {
  return new Promise(resolve => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 4000);
    image.onload = () => { clearTimeout(timer); resolve(image); };
    image.onerror = () => { clearTimeout(timer); resolve(null); };
    image.src = url;
  });
}

// The only uploaded file used in the export is the explicitly chosen cover.
// Resample it before embedding so a full-size camera image won't bloat the PDF.
export async function pdfCover(trip, width, height, rtl) {
  const cover = trip.coverDoc;
  let blobUrl;
  try {
    if (cover) blobUrl = await objectUrlFor(cover.id, cover.storagePath).catch(() => null);
    const remote = trip.photoUrl || trip.destinations.find(d => d.photoUrl)?.photoUrl;
    let image = blobUrl && await loadPhoto(blobUrl);
    if (!image && remote) image = await loadPhoto(remote);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * 3);
    canvas.height = Math.round(height * 3);
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = print.evergreen;
    ctx.fillRect(0, 0, w, h);
    if (image) {
      const scale = Math.max(w / image.width, h / image.height);
      const dw = image.width * scale;
      const dh = image.height * scale;
      ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
    } else {
      // The same contour motif as the gallery's photo-free covers.
      ctx.strokeStyle = print.mint;
      ctx.globalAlpha = .25;
      ctx.lineWidth = 2;
      for (let radius = 30; radius < w * 1.4; radius += 46) {
        ctx.beginPath();
        ctx.ellipse(w * (rtl ? .18 : .82), h * .28, radius * 1.3, radius, rtl ? .5 : -.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    const shade = ctx.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, `${print.deep}15`);
    shade.addColorStop(.62, `${print.deep}86`);
    shade.addColorStop(1, `${print.deep}f5`);
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    return canvas.toDataURL('image/jpeg', .9);
  } finally {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
  }
}
