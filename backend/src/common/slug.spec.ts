import { toSlug } from './slug';

describe('toSlug', () => {
  it.each([
    ['NestJS in Depth!', 'nestjs-in-depth'],
    ['  Café & Crème  ', 'cafe-creme'],
    ['كورس عربي', 'كورس-عربي'],
    ['البرمجة بلغة Node.js', 'البرمجة-بلغة-node-js'],
    ['مُقَدِّمَة', 'مقدمة'],
    ['!!!', ''],
  ])('%s -> %s', (input, expected) => {
    expect(toSlug(input)).toBe(expected);
  });

  it('respects the max length without a trailing dash', () => {
    expect(toSlug('a b c d e f', 4)).toBe('a-b');
  });
});
