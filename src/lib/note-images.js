// Note-only image contract. An explicit [] means removed; legacy image is fallback only.
export const MAX_NOTE_IMAGES = 9;
export function noteImages(record = {}) {
  const values = Array.isArray(record.images) ? record.images : [record.image];
  return values.filter(v => typeof v === 'string' && v.trim()).map(v => v.trim()).slice(0, MAX_NOTE_IMAGES);
}

// 与 images 一一对应的缩略图；缺位回退原图，旧记录不需要迁移。
export function noteThumbs(record = {}) {
  const images = noteImages(record);
  const values = Array.isArray(record.image_thumbs) ? record.image_thumbs : [];
  return images.map((url, index) => {
    const thumb = values[index];
    return typeof thumb === 'string' && thumb.trim() ? thumb.trim() : url;
  });
}

// 列表渲染用的那张：有缩略图用缩略图，没有就用原图。
export function noteImageList(record = {}) {
  const images = noteImages(record);
  const thumbs = noteThumbs(record);
  return images.map((url, index) => ({ url, thumb: thumbs[index] || url }));
}

// GIF 不重编码（会丢帧）；HEIC 在 Safari 里能解码，就当场转成 JPEG，少一道“先导出”的手续。
const SCALE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function canScale() {
  return typeof document !== 'undefined' && typeof document.createElement === 'function'
    && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';
}

function paint(bitmap, edge) {
  const width = Number(bitmap.width || bitmap.naturalWidth || 0);
  const height = Number(bitmap.height || bitmap.naturalHeight || 0);
  if (!width || !height) return null;
  const scale = Math.min(1, edge / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext?.('2d');
  if (!context) return null;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function blobOf(canvas, type, quality) {
  return new Promise(resolve => {
    try { canvas.toBlob(blob => resolve(blob && blob.size ? blob : null), type, quality); }
    catch (_) { resolve(null); }
  });
}

function loadImage(file) {
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('这张图片浏览器打不开，换 JPG / PNG 再试'));
    image.src = url;
  }).finally(() => URL.revokeObjectURL?.(url));
}

// 上传前统一压一次：手机原图常见 4–8MB，既容易撞上单张上限，也让列表白白拉原图。
// 长边 1920 / 质量 0.82 基本能把一张手机照压到 0.4–1.2MB，看图和发回聊天都够用。
// 压缩失败不是错误路径，原文件照常上传。
export async function prepareNoteUpload(file, options = {}) {
  const { fullEdge = 1920, thumbEdge = 400, quality = 0.82, thumbQuality = 0.7 } = options;
  const fallback = { full: file, thumb: null };
  if (!file || !canScale() || !SCALE_TYPES.includes(String(file.type || '').toLowerCase())) return fallback;
  let bitmap;
  try { bitmap = await loadImage(file); }
  catch (_) { return fallback; }
  const stamp = Date.now();
  const named = blob => (typeof File === 'function'
    ? new File([blob], `photo-${stamp}.jpg`, { type: 'image/jpeg', lastModified: stamp })
    : blob);
  let full = file;
  try {
    const canvas = paint(bitmap, fullEdge);
    const blob = canvas && await blobOf(canvas, 'image/jpeg', quality);
    // 已经比阈值小的图不再重编码（二次压缩只掉质量，不掉体积）；不支持直传的格式无论如何都要转一次。
    const mustConvert = !UPLOAD_TYPES.includes(String(file.type || '').toLowerCase());
    if (blob && (mustConvert || blob.size < (file.size || 0))) full = named(blob);
  } catch (_) { full = file; }
  let thumb = null;
  try {
    const canvas = paint(bitmap, thumbEdge);
    const blob = canvas && await blobOf(canvas, 'image/jpeg', thumbQuality);
    if (blob?.size) thumb = named(blob);
  } catch (_) { thumb = null; }
  return { full, thumb };
}

// Files stay in this editor's memory; only successful URLs enter records/drafts.
export function createNoteImageQueue(record = {}, objectURL = URL) {
  // 缩略图只认记录里真有的那几张；旧记录没缩略图就留空，渲染时回退原图，不把原图地址复制成“缩略图”。
  const existingThumbs = Array.isArray(record.image_thumbs) ? record.image_thumbs : [];
  const entries = noteImages(record).map((url, index) => ({ url, thumb: existingThumbs[index] || '' }));
  let running = false, disposed = false;
  const release = entry => { if (entry.preview) { objectURL.revokeObjectURL(entry.preview); delete entry.preview; } };
  return {
    entries,
    get pending() { return entries.some(entry => entry.file); },
    get busy() { return running; },
    // 上传失败、但原文件还在手上的条目：界面据此给出「重试上传」入口。
    get failed() { return entries.filter(entry => entry.file && entry.error); },
    urls() { return entries.filter(entry => entry.url).map(entry => entry.url); },
    thumbs() { return entries.filter(entry => entry.url).map(entry => entry.thumb || ''); },
    add(files) {
      if (running || disposed) return 0;
      const accepted = Array.from(files).filter(file => file?.type?.startsWith('image/')).slice(0, Math.max(0, MAX_NOTE_IMAGES - entries.length));
      for (const file of accepted) {
        const entry = { file, preview: objectURL.createObjectURL(file), error: '' };
        // 选完就开始压：一张要一两百毫秒，堆到点保存那一下会让人觉得卡住了。
        // 压好的结果留在条目上，重试上传时不用再压一遍。
        entry.ready = prepareNoteUpload(file).catch(() => ({ full: file, thumb: null }));
        entries.push(entry);
      }
      return accepted.length;
    },
    addURL(url) {
      if (running || entries.length >= MAX_NOTE_IMAGES || !url.trim()) return false;
      entries.push({ url: url.trim() }); return true;
    },
    remove(index) { if (!running) entries.splice(index, 1).forEach(release); },
    dispose() { disposed = true; entries.forEach(release); },
    async upload(uploadOne, identityOK, changed = () => {}) {
      if (running) return;
      running = true;
      try {
        for (const entry of entries) {
          if (!entry.file) continue;
          try {
            if (disposed) throw new Error('编辑器已关闭，请重新打开');
            if (!identityOK()) throw new Error('账号已变化，请切回原账号后重试');
            // 压缩在选中时已经做过，这里直接用它的结果；失败条目重试时也复用同一份 prepared。
            const prepared = await (entry.ready || prepareNoteUpload(entry.file));
            entry.prepared = prepared;
            const result = await uploadOne(entry.file, entry);
            const url = typeof result === 'string' ? result : result?.url;
            if (!url) throw new Error('上传未返回图片地址');
            entry.url = url;
            entry.thumb = (typeof result === 'object' && result?.thumbUrl) || '';
            delete entry.file; delete entry.ready; delete entry.prepared; entry.error = ''; release(entry);
            changed();
          } catch (error) {
            entry.error = error.message || '图片上传失败'; changed();
            break; // Keep successes, failed file and all unattempted files in order.
          }
        }
      } finally { running = false; }
    },
  };
}
