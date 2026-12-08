import { describe, expect, it } from 'vitest';
import { unpadded } from '../src/core/affixes.ts';
import { rank, untailed } from '../src/core/match.ts';
import type { Entry } from '../src/core/types.ts';

describe('empty affixes', () => {
  it('strips one empty affix from a query when enough is left', () => {
    expect(unpadded('qiuhehao')).toContain('qiuhe');
    expect(unpadded('duishuhanshu')).toContain('duishu');
    expect(unpadded('qiuhanglieshi')).toContain('hanglieshi');
    expect(unpadded('genhao')).toEqual([]); // "gen" is too short to stand alone
    expect(unpadded('求和号')).toContain('求和');
  });
});

describe('a whole name with a short tail', () => {
  const sin: Entry = {
    id: 'sin',
    latex: '\\sin',
    cat: 'function',
    prior: 4,
    names: { 'zh-Hans': '正弦' },
    keys: [{ label: '正弦', lang: 'zh-Hans', zh: '正弦', units: ['zheng', 'xian'] }],
  };
  it('cuts one character or up to three letters when a real name is left', () => {
    expect(untailed('正弦值')).toEqual(['正弦']);
    expect(untailed('正弦')).toEqual([]);
    expect(untailed('zhengxianzhi')).toContain('zhengxian');
    expect(untailed('pin')).toEqual([]);
  });
  it('finds the entry, a bit below an exact match', () => {
    const [hit] = rank([sin], '正弦值');
    expect(hit?.base).toBe(86);
    expect(rank([sin], 'zhengxianzhi')[0]?.base).toBe(86);
    expect(rank([sin], 'zhengxian')[0]?.base).toBe(100);
  });
});
