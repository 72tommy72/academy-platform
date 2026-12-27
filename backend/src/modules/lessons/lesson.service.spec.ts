import { estimateReadingSeconds } from './lesson.service';

describe('estimateReadingSeconds', () => {
  const words = (n: number) => Array.from({ length: n }, () => 'w').join(' ');

  it('returns null for empty content', () => {
    expect(estimateReadingSeconds(null)).toBeNull();
    expect(estimateReadingSeconds('   ')).toBeNull();
  });

  it('rounds up to whole minutes at 200 words per minute', () => {
    expect(estimateReadingSeconds(words(1))).toBe(60);
    expect(estimateReadingSeconds(words(200))).toBe(60);
    expect(estimateReadingSeconds(words(201))).toBe(120);
  });
});
