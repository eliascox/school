import {
  ArgumentMetadata,
  BadRequestException,
  Injectable,
  PipeTransform,
} from '@nestjs/common';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_INSPECTION_DEPTH = 32;

function inspectValueSafety(
  value: unknown,
  visited: Set<object>,
  depth = 0,
): void {
  if (depth > MAX_INSPECTION_DEPTH) {
    throw new BadRequestException('Payload nesting depth exceeded safe limit');
  }
  if (value === null || typeof value !== 'object') {
    return;
  }
  if (visited.has(value)) {
    return;
  }
  visited.add(value);

  if (Array.isArray(value)) {
    for (const item of value) {
      inspectValueSafety(item, visited, depth + 1);
    }
    return;
  }

  const record = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(record)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new BadRequestException(`Forbidden property key rejected: ${key}`);
    }
    inspectValueSafety(record[key], visited, depth + 1);
  }
}

/**
 * Global NestJS input sanitization pipe that blocks prototype-pollution keys
 * and excessive payload nesting across request bodies and query parameters.
 */
@Injectable()
export class StrictBodySanitizationPipe implements PipeTransform {
  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    if (
      (metadata.type === 'body' || metadata.type === 'query') &&
      value !== null &&
      value !== undefined
    ) {
      inspectValueSafety(value, new Set<object>(), 0);
    }
    return value;
  }
}
