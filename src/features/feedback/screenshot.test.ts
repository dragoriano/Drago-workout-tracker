import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareScreenshot } from './screenshot';

function pngHeader(width: number, height: number) {
  const bytes = Buffer.alloc(24);
  bytes.writeBigUInt64BE(0x89504e470d0a1a0an);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

test('rejects unsupported, oversized, and excessively large decoded inputs', async (t) => {
  const objectUrl = t.mock.method(URL, 'createObjectURL');
  const mislabeled = new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'screenshot.png', { type: 'image/png' });
  await assert.rejects(prepareScreenshot(mislabeled), /valid PNG, JPEG, or WebP/);
  await assert.rejects(prepareScreenshot(new File([new Uint8Array(20 * 1024 * 1024 + 1)], 'large.jpg')), /20 MiB/);
  await assert.rejects(prepareScreenshot(new File([pngHeader(10_000, 10_000)], 'wide.png')), /smaller dimensions/);
  assert.equal(objectUrl.mock.callCount(), 0);
});

test('recognizes supported signatures independently of the filename and enforces the JPEG byte and edge limits', async (t) => {
  const sourceTypes: string[] = [];
  t.mock.method(URL, 'createObjectURL', (input: Blob) => {
    sourceTypes.push(input.type);
    return 'blob:test-attachment';
  });
  const revoke = t.mock.method(URL, 'revokeObjectURL');
  const encoded: { width: number; height: number; type: string; size: number }[] = [];
  class MockImage {
    naturalWidth = 3200;
    naturalHeight = 2000;
    async decode() {}
  }
  class MockFileReader {
    result = '';
    onload?: () => void;
    readAsDataURL(blob: Blob) {
      void blob.arrayBuffer().then((data) => {
        this.result = `data:${blob.type};base64,${Buffer.from(data).toString('base64')}`;
        this.onload?.();
      });
    }
  }
  const fakeDocument = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({ fillRect() {}, drawImage() {} }),
      toBlob(callback: (blob: Blob) => void, type: string) {
        const size = this.width === 1600 ? 1024 * 1024 + 1 : 1024 * 1024;
        encoded.push({ width: this.width, height: this.height, type, size });
        callback(new Blob([new Uint8Array(size)], { type }));
      },
    }),
  };
  const globals = { Image: MockImage, FileReader: MockFileReader, document: fakeDocument };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }

  const jpeg = Buffer.from('ffd8ffe0000600000000ffc000080107d00c8003000000000000', 'hex');
  const webp = Buffer.alloc(30);
  webp.write('RIFF', 0);
  webp.write('WEBPVP8 ', 8);
  webp.set([0x63, 0x9d, 0x01, 0x2a], 22);
  webp.writeUInt16LE(3200, 26);
  webp.writeUInt16LE(2000, 28);
  for (const bytes of [pngHeader(3200, 2000), jpeg, webp]) {
    const result = await prepareScreenshot(new File([bytes], 'screenshot', { type: 'application/octet-stream' }));
    assert.match(result, /^data:image\/jpeg;base64,/);
    assert.equal(Buffer.from(result.split(',')[1], 'base64').length, 1024 * 1024);
  }
  assert.deepEqual(sourceTypes, ['image/png', 'image/jpeg', 'image/webp']);
  assert.equal(revoke.mock.callCount(), 3);
  assert.equal(encoded[0].width, 1600);
  assert.deepEqual(encoded.at(-1), { width: 1200, height: 750, type: 'image/jpeg', size: 1024 * 1024 });
});
