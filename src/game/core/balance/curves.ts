/**
 * Deklaratywna specyfikacja krzywych liczbowych skalowania po poziomie (100% JSON, zero funkcji).
 */
export type NumericCurveSpec =
  | { readonly kind: 'linear'; readonly base: number; readonly perLevel: number }
  | { readonly kind: 'exponential'; readonly base: number; readonly growthRate: number }
  | { readonly kind: 'polynomial'; readonly base: number; readonly linear: number; readonly quadratic: number }
  | { readonly kind: 'table'; readonly valuesByLevel: readonly number[]; readonly overflowPerLevel?: number };

/**
 * Ewaluuje krzywą liczbową dla podanego poziomu (`level = 1` odpowiada wartości bazowej).
 */
export function evaluateNumericCurve(spec: NumericCurveSpec, level: number): number {
  const safeLevel = Number.isFinite(level) ? level : 1;
  const d = Math.max(0, safeLevel - 1);

  switch (spec.kind) {
    case 'linear':
      return spec.base + d * spec.perLevel;
    case 'exponential':
      return spec.base * Math.pow(1 + spec.growthRate, d);
    case 'polynomial':
      return spec.base + spec.linear * d + spec.quadratic * d * d;
    case 'table': {
      const len = spec.valuesByLevel.length;
      if (len === 0) {
        return 0;
      }
      const idx = Math.max(0, Math.floor(safeLevel) - 1);
      if (idx < len) {
        return spec.valuesByLevel[idx] ?? 0;
      }
      const last = spec.valuesByLevel[len - 1] ?? 0;
      const overflow = Math.max(0, safeLevel - len);
      return last + overflow * (spec.overflowPerLevel ?? 0);
    }
  }
}

/**
 * Waliduje poprawność specyfikacji krzywej liczbowej i zwraca listę komunikatów błędów.
 */
export function validateNumericCurve(spec: NumericCurveSpec, path: string): string[] {
  const errors: string[] = [];

  switch (spec.kind) {
    case 'linear': {
      if (!Number.isFinite(spec.base)) {
        errors.push(`${path}.base musi być skończoną liczbą.`);
      }
      if (!Number.isFinite(spec.perLevel)) {
        errors.push(`${path}.perLevel musi być skończoną liczbą.`);
      }
      break;
    }
    case 'exponential': {
      if (!Number.isFinite(spec.base)) {
        errors.push(`${path}.base musi być skończoną liczbą.`);
      }
      if (!Number.isFinite(spec.growthRate)) {
        errors.push(`${path}.growthRate musi być skończoną liczbą.`);
      } else if (spec.growthRate <= -1) {
        errors.push(`${path}.growthRate musi być większe niż -1.`);
      }
      break;
    }
    case 'polynomial': {
      if (!Number.isFinite(spec.base)) {
        errors.push(`${path}.base musi być skończoną liczbą.`);
      }
      if (!Number.isFinite(spec.linear)) {
        errors.push(`${path}.linear musi być skończoną liczbą.`);
      }
      if (!Number.isFinite(spec.quadratic)) {
        errors.push(`${path}.quadratic musi być skończoną liczbą.`);
      }
      break;
    }
    case 'table': {
      if (spec.valuesByLevel.length === 0) {
        errors.push(`${path}.valuesByLevel nie może być puste.`);
      }
      for (let i = 0; i < spec.valuesByLevel.length; i += 1) {
        const val = spec.valuesByLevel[i];
        if (val === undefined || !Number.isFinite(val)) {
          errors.push(`${path}.valuesByLevel[${i}] musi być skończoną liczbą.`);
        }
      }
      if (spec.overflowPerLevel !== undefined && !Number.isFinite(spec.overflowPerLevel)) {
        errors.push(`${path}.overflowPerLevel musi być skończoną liczbą.`);
      }
      break;
    }
  }

  return errors;
}
