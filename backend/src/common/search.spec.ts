import { normalizeForSearch, toPrefixTsQuery } from './search';

describe('search helpers', () => {
  it('normalises Arabic spelling variants', () => {
    expect(normalizeForSearch('أحمد إبراهيم آمنة مدرسة مصطفى')).toBe(
      'احمد ابراهيم امنه مدرسه مصطفي',
    );
    expect(normalizeForSearch('مُقَدِّمَة')).toBe('مقدمه');
  });

  it('builds a prefix query from letters and digits only', () => {
    expect(toPrefixTsQuery('Node.js  basics')).toBe('node:* & js:* & basics:*');
    expect(toPrefixTsQuery("x' | ! & (y)")).toBe('x:* & y:*');
    expect(toPrefixTsQuery('!!!')).toBeNull();
  });
});
