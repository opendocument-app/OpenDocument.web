import { expect, test } from 'vitest';
import { typeOf } from '../../src/scripts/viewer/pictures';

test('the bytes say the type, not the name', async () => {
  expect(await typeOf(new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'a.png', { type: 'image/png' }))).toBe('image/jpeg');
  expect(await typeOf(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])], 'a.jpg'))).toBe('image/png');
  expect(await typeOf(new File(['GIF89a..'], 'a'))).toBe('image/gif');
  expect(await typeOf(new File(['RIFF....WEBP'], 'a.png', { type: 'image/png' }))).toBeNull();
});
