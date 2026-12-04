import * as fs from 'node:fs';
import * as path from 'node:path';
import { BadRequestException } from '@nestjs/common';
import { StrictBodySanitizationPipe } from './strict-body-sanitization.pipe';

describe('StrictBodySanitizationPipe', () => {
  const pipe = new StrictBodySanitizationPipe();

  it('passes safe objects, arrays, and primitive params unchanged', () => {
    const payload = {
      name: 'Rahim',
      grades: [6, 7, 8],
      meta: { active: true },
    };
    expect(pipe.transform(payload, { type: 'body' })).toEqual(payload);
    expect(pipe.transform('class-1', { type: 'param' })).toBe('class-1');
  });

  it('blocks prototype-pollution keys (__proto__, constructor, prototype) recursively', () => {
    const protoObj: unknown = JSON.parse(
      '{"__proto__":{"role":"SUPER_ADMIN"},"name":"x"}',
    );
    expect(() => pipe.transform(protoObj, { type: 'body' })).toThrow(
      BadRequestException,
    );

    expect(() =>
      pipe.transform(
        { nested: { constructor: { prototype: { admin: true } } } },
        { type: 'body' },
      ),
    ).toThrow(BadRequestException);

    expect(() =>
      pipe.transform([{ prototype: 'bad' }], { type: 'body' }),
    ).toThrow(BadRequestException);
  });

  it('is registered globally in main.ts', () => {
    const mainTs = fs.readFileSync(
      path.resolve(__dirname, '..', '..', 'main.ts'),
      'utf8',
    );
    expect(mainTs).toContain('useGlobalPipes');
    expect(mainTs).toContain('StrictBodySanitizationPipe');
  });
});
