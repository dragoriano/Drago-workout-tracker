const MAX_ATTACHMENT_BYTES = 1024 * 1024;
const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const MAX_INPUT_PIXELS = 32 * 1024 * 1024;
const MAX_INPUT_EDGE = 16_384;
const MAX_OUTPUT_EDGE = 1600;
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

const PRIVATE_ELEMENTS = [
  '[data-report-private]', '[data-report-sensitive]', '[data-sensitive]', '[data-private]',
  'img', 'picture', 'video', 'audio', 'canvas', 'iframe', 'object', 'embed',
  'input[type="password"]', 'input[type="file"]', 'input[type="hidden"]', 'input[type="image"]',
  'input[autocomplete~="current-password"]', 'input[autocomplete~="new-password"]',
  'input[autocomplete~="one-time-code"]', 'input[autocomplete*="cc-"]',
].join(',');

const SVG_ELEMENTS = new Set([
  'svg', 'g', 'defs', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'pattern',
]);

// The SVG snapshot has no stylesheets, so preserve the computed styles used in its rendering.
const SNAPSHOT_STYLES = new RegExp(`^(?:${[
  'accent-color|align(?:-.+)?|appearance|backdrop-filter|background(?:-.+)?',
  'border(?:-.+)?|bottom|box-(?:shadow|sizing)|clip(?:-.+)?|color(?:-.+)?|column(?:-.+)?',
  'contain|content|direction|display|fill(?:-.+)?|filter|flex(?:-.+)?|float|font(?:-.+)?',
  'gap|grid(?:-.+)?|height|inset(?:-.+)?|isolation|justify-.+|left|letter-spacing|line-height',
  'list-style(?:-.+)?|margin(?:-.+)?|mask(?:-.+)?|(?:max|min)-(?:height|width)|mix-blend-mode',
  'object(?:-.+)?|opacity|order|outline(?:-.+)?|overflow(?:-.+)?|padding(?:-.+)?',
  'perspective(?:-.+)?|place-.+|position|right|rotate|row-gap|scale|shape(?:-.+)?|stop(?:-.+)?',
  'stroke(?:-.+)?|text(?:-.+)?|top|transform(?:-.+)?|translate|vertical-align|visibility',
  'white-space(?:-.+)?|width|word(?:-.+)?|writing-mode|z-index|-webkit-line-clamp|-webkit-box-orient|-webkit-text-.+',
].join('|')})$`);

function containsImageResource(value: string) {
  // Keep local SVG paint/filter references, but drop URLs and other CSS image resources.
  return /url\s*\(|image-set\s*\(|\bimage\s*\(|paint\s*\(|element\s*\(/i.test(
    value.replace(/url\(\s*(['"]?)#[\w:-]+\1\s*\)/gi, ''),
  );
}

function copyStyle(source: CSSStyleDeclaration, target: CSSStyleDeclaration) {
  for (let index = 0; index < source.length; index++) {
    const property = source.item(index);
    if (!SNAPSHOT_STYLES.test(property)) continue;
    const value = source.getPropertyValue(property);
    if (!containsImageResource(value)) target.setProperty(property, value);
  }
  target.animation = 'none';
  target.transition = 'none';
  target.caretColor = 'transparent';
  target.contentVisibility = 'visible';
}

function addPseudoElements(source: Element, clone: HTMLElement, rules: string[]) {
  for (const pseudo of ['::before', '::after', '::placeholder']) {
    if (pseudo === '::placeholder' && !(source instanceof HTMLInputElement || source instanceof HTMLTextAreaElement)) continue;
    const computed = getComputedStyle(source, pseudo);
    if (pseudo !== '::placeholder' && ['none', 'normal', ''].includes(computed.content)) continue;
    if (containsImageResource(computed.content)) continue;
    const declaration = document.createElement('span').style;
    copyStyle(computed, declaration);
    const selector = `report-pseudo-${rules.length}`;
    clone.classList.add(selector);
    rules.push(`.${selector}${pseudo}{${declaration.cssText}}`);
  }
}

interface ScrollFrame {
  source: HTMLElement;
  clone: HTMLElement;
}

function scrollContent(source: HTMLElement, clone: HTMLElement, computed: CSSStyleDeclaration) {
  const content = document.createElement('div');
  const width = source.clientWidth;
  const height = source.clientHeight;
  // A clone starts at scroll offset zero. Offset its contents inside an equivalent
  // clipped box, preserving the scrolling element's sizing in the surrounding layout.
  Object.assign(content.style, {
    position: 'absolute',
    left: `${-source.scrollLeft}px`,
    top: `${-source.scrollTop}px`,
    boxSizing: 'border-box',
    width: `${width}px`,
    height: `${height}px`,
    display: computed.display.includes('flex') || computed.display.includes('grid') ? computed.display : 'flow-root',
    padding: computed.padding,
    flexDirection: computed.flexDirection,
    flexWrap: computed.flexWrap,
    alignItems: computed.alignItems,
    justifyContent: computed.justifyContent,
    alignContent: computed.alignContent,
    gap: computed.gap,
    gridTemplateColumns: computed.gridTemplateColumns,
    gridTemplateRows: computed.gridTemplateRows,
    gridAutoFlow: computed.gridAutoFlow,
  });
  if (computed.position === 'static') clone.style.position = 'relative';
  clone.style.overflow = 'hidden';
  clone.append(content);
  return content;
}

function cloneVisibleTree(source: Node, rules: string[], scrollFrame?: ScrollFrame): Node | null {
  if (source.nodeType === Node.TEXT_NODE) return document.createTextNode(source.textContent ?? '');
  if (!(source instanceof Element)) return null;
  const computed = getComputedStyle(source);
  if (computed.display === 'none' || ['script', 'style', 'link', 'template'].includes(source.localName)) return null;

  if (source instanceof SVGElement) {
    if (!SVG_ELEMENTS.has(source.localName) || source.matches(PRIVATE_ELEMENTS)) return null;
    const clone = document.createElementNS(SVG_NAMESPACE, source.localName);
    for (const { name, value } of source.attributes) {
      if (/^(style|class|on.*|.*href|.*:.*|data-.*|aria-.*)$/i.test(name) || containsImageResource(value)) continue;
      clone.setAttribute(name, value);
    }
    copyStyle(computed, clone.style);
    for (const child of source.childNodes) {
      const clonedChild = cloneVisibleTree(child, rules);
      if (clonedChild) clone.append(clonedChild);
    }
    return clone;
  }

  if (!(source instanceof HTMLElement)) return null;
  if (source.matches(PRIVATE_ELEMENTS)) {
    const placeholder = document.createElement('div');
    copyStyle(computed, placeholder.style);
    if (computed.display === 'inline') placeholder.style.display = 'inline-block';
    placeholder.style.visibility = 'hidden';
    return placeholder;
  }

  const clone = document.createElement(source.localName.includes('-') ? 'div' : source.localName);
  copyStyle(computed, clone.style);
  // The detached SVG uses system fonts. Preserve single-line captions even if
  // fallback glyphs measure slightly wider than the original font.
  if (source.childElementCount === 0 && source.textContent?.trim() && computed.whiteSpace === 'normal') {
    const range = document.createRange();
    range.selectNodeContents(source);
    if (range.getClientRects().length === 1) clone.style.whiteSpace = 'nowrap';
  }
  clone.setAttribute('dir', computed.direction);
  if (source instanceof HTMLInputElement && clone instanceof HTMLInputElement) {
    clone.type = source.type;
    clone.setAttribute('value', source.value);
    clone.placeholder = source.placeholder;
    if (source.checked) clone.setAttribute('checked', '');
  }
  if (source instanceof HTMLTextAreaElement && clone instanceof HTMLTextAreaElement) {
    clone.placeholder = source.placeholder;
  }
  if (source instanceof HTMLOptionElement && source.selected) clone.setAttribute('selected', '');
  if (source instanceof HTMLDetailsElement && source.open) clone.setAttribute('open', '');

  const hasScrollOffset = !!(source.scrollTop || source.scrollLeft);
  const content = hasScrollOffset ? scrollContent(source, clone, computed) : clone;
  const childScrollFrame = hasScrollOffset ? { source, clone } : scrollFrame;
  if (source instanceof HTMLTextAreaElement) {
    clone.textContent = source.value;
  } else {
    for (const child of source.childNodes) {
      const clonedChild = cloneVisibleTree(child, rules, childScrollFrame);
      if (clonedChild) content.append(clonedChild);
    }
  }
  addPseudoElements(source, clone, rules);

  if (computed.position === 'sticky' && scrollFrame) {
    const bounds = source.getBoundingClientRect();
    const frameBounds = scrollFrame.source.getBoundingClientRect();
    const placeholder = document.createElement('div');
    placeholder.style.cssText = clone.style.cssText;
    placeholder.style.visibility = 'hidden';
    Object.assign(clone.style, {
      position: 'absolute',
      margin: '0',
      right: 'auto',
      bottom: 'auto',
      left: `${bounds.left - frameBounds.left - scrollFrame.source.clientLeft}px`,
      top: `${bounds.top - frameBounds.top - scrollFrame.source.clientTop}px`,
    });
    scrollFrame.clone.append(clone);
    return placeholder;
  }
  return clone;
}

function makeCanvas(width: number, height: number, scale = 1) {
  const canvas = document.createElement('canvas');
  scale = Math.min(scale, MAX_OUTPUT_EDGE / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Screenshot processing is unavailable in this browser.');
  return { canvas, context };
}

async function encodeScreenshot(canvas: HTMLCanvasElement): Promise<string> {
  for (const quality of [0.86, 0.7, 0.5]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob?.type !== 'image/jpeg') throw new Error('Could not encode a JPEG screenshot.');
    if (blob.size <= MAX_ATTACHMENT_BYTES) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error('Could not read the prepared screenshot.'));
        reader.readAsDataURL(blob);
      });
    }
  }
  if (Math.max(canvas.width, canvas.height) <= 320) throw new Error('Could not reduce the screenshot to 1 MiB.');
  const smaller = makeCanvas(canvas.width, canvas.height, 0.75);
  smaller.context.drawImage(canvas, 0, 0, smaller.canvas.width, smaller.canvas.height);
  return encodeScreenshot(smaller.canvas);
}

async function decodeImage(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

export async function captureScreenshot(): Promise<string> {
  const app = document.getElementById('root');
  if (!app?.firstElementChild) throw new Error('The app view is not ready to capture.');
  const viewport = window.visualViewport;
  const width = viewport?.width ?? window.innerWidth;
  const height = viewport?.height ?? window.innerHeight;
  if (!width || !height) throw new Error('The app view is not ready to capture.');

  const rules: string[] = [];
  const snapshot = cloneVisibleTree(app, rules);
  if (!snapshot) throw new Error('The app view is not ready to capture.');
  const bodyStyle = getComputedStyle(document.body);
  const surface = document.createElementNS(HTML_NAMESPACE, 'div');
  copyStyle(bodyStyle, surface.style);
  Object.assign(surface.style, { margin: '0', width: '100%', height: '100%', overflow: 'hidden' });
  const pseudoStyles = document.createElement('style');
  pseudoStyles.textContent = '*{scrollbar-width:none}*::-webkit-scrollbar{display:none}\n' + rules.join('\n');
  surface.append(pseudoStyles, snapshot);

  // Render the detached snapshot as an image. Nothing from it is mounted into the app.
  const { canvas, context } = makeCanvas(width, height, window.devicePixelRatio || 1);
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('width', `${canvas.width}`);
  svg.setAttribute('height', `${canvas.height}`);
  svg.setAttribute('viewBox', `${viewport?.offsetLeft ?? 0} ${viewport?.offsetTop ?? 0} ${width} ${height}`);
  const region = document.createElementNS(SVG_NAMESPACE, 'foreignObject');
  region.setAttribute('width', `${window.innerWidth}`);
  region.setAttribute('height', `${window.innerHeight}`);
  region.append(surface);
  svg.append(region);

  context.fillStyle = bodyStyle.backgroundColor;
  context.fillRect(0, 0, canvas.width, canvas.height);
  // A data URL keeps foreignObject rendering origin-clean in Chromium.
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
  const image = await decodeImage(url);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return encodeScreenshot(canvas);
}

function readJpegSize(bytes: DataView): [number, number] | undefined {
  let offset = 2;
  while (offset + 4 < bytes.byteLength && bytes.getUint8(offset++) === 0xff) {
    const marker = bytes.getUint8(offset++);
    if (marker === 0xff) {
      offset--;
      continue;
    }
    const length = bytes.getUint16(offset);
    if (length < 2 || offset + length > bytes.byteLength || marker === 0xda || marker === 0xd9) return;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 8) {
      return [bytes.getUint16(offset + 5), bytes.getUint16(offset + 3)];
    }
    offset += length;
  }
}

function readWebpSize(bytes: DataView): [number, number] | undefined {
  const signature = bytes.getUint32(12);
  if (signature === 0x56503858 && bytes.byteLength >= 30) { // VP8X
    const read24 = (offset: number) => bytes.getUint16(offset, true) + bytes.getUint8(offset + 2) * 65536;
    return [1 + read24(24), 1 + read24(27)];
  }
  if (signature === 0x5650384c && bytes.getUint8(20) === 0x2f) { // VP8L
    const size = bytes.getUint32(21, true);
    return [1 + (size & 0x3fff), 1 + ((size >>> 14) & 0x3fff)];
  }
  if (signature === 0x56503820 && bytes.byteLength >= 30 && (bytes.getUint32(22) & 0xffffff) === 0x9d012a) {
    return [bytes.getUint16(26, true) & 0x3fff, bytes.getUint16(28, true) & 0x3fff];
  }
}

function readImageHeader(data: ArrayBuffer): { type: string; size: [number, number] } | undefined {
  const bytes = new DataView(data);
  if (bytes.byteLength < 24) return;
  if (bytes.getBigUint64(0) === 0x89504e470d0a1a0an && bytes.getUint32(8) === 13 && bytes.getUint32(12) === 0x49484452) {
    return { type: 'image/png', size: [bytes.getUint32(16), bytes.getUint32(20)] };
  }
  if (bytes.getUint16(0) === 0xffd8) {
    const size = readJpegSize(bytes);
    if (size) return { type: 'image/jpeg', size };
  }
  if (bytes.byteLength >= 25 && bytes.getUint32(0) === 0x52494646 && bytes.getUint32(8) === 0x57454250) {
    const size = readWebpSize(bytes);
    if (size) return { type: 'image/webp', size };
  }
}

function checkInputDimensions(width: number, height: number) {
  if (!width || !height) throw new Error('Could not read the screenshot dimensions.');
  if (Math.max(width, height) > MAX_INPUT_EDGE || width * height > MAX_INPUT_PIXELS) {
    throw new Error('Choose a screenshot with smaller dimensions.');
  }
}

export async function prepareScreenshot(file: File): Promise<string> {
  if (file.size > MAX_INPUT_BYTES) throw new Error('Choose a screenshot of 20 MiB or less.');
  const data = await file.arrayBuffer();
  const header = readImageHeader(data);
  if (!header) throw new Error('Choose a valid PNG, JPEG, or WebP screenshot.');
  checkInputDimensions(...header.size);

  const url = URL.createObjectURL(new Blob([data], { type: header.type }));
  try {
    const image = await decodeImage(url).catch(() => {
      throw new Error('Could not open the screenshot. Choose a valid PNG, JPEG, or WebP image.');
    });
    checkInputDimensions(image.naturalWidth, image.naturalHeight);
    const { canvas, context } = makeCanvas(image.naturalWidth, image.naturalHeight);
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Re-encoding the decoded pixels drops metadata from the original file.
    return await encodeScreenshot(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}
