import { ValidationError } from "./errors.js";

export function parseNumber(value: string): number {
  const n = Number(value);
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(n)) {
    throw new ValidationError(`Expected a number, got '${value}'.`);
  }
  return n;
}

export function parseInteger(value: string): number {
  const n = parseNumber(value);
  if (!Number.isSafeInteger(n)) throw new ValidationError(`Expected an integer, got '${value}'.`);
  return n;
}

export function parseFraction(value: string): number {
  const n = parseNumber(value);
  if (n < 0 || n > 1) throw new ValidationError("Expected a number from 0 to 1.");
  return n;
}
