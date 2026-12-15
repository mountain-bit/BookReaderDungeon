import type { CombatActorSnapshot, DerivedStatKey } from '../../registry/definitions';
import type { BaseStats, HeroState, StatKey } from '../../shared/types';

export type ActorScopeRole =
  | 'self'
  | 'actor'
  | 'attacker'
  | 'target'
  | 'defender'
  | 'hero'
  | 'caster'
  | 'killer'
  | 'victim';

export type ActorMetricKey =
  | 'level'
  | 'currentHp'
  | 'maxHp'
  | 'hpRatio'
  | 'currentMana'
  | 'maxMana'
  | 'manaRatio'
  | `baseStats.${StatKey}`
  | `derived.${DerivedStatKey}`;

export type FormulaVarPath =
  | `${ActorScopeRole}.${ActorMetricKey}`
  | 'stacks'
  | 'remainingTurns'
  | 'turn'
  | 'distance'
  | 'baseDamage'
  | 'incomingDamage'
  | 'damageDealt'
  | 'difficultyLevel'
  | 'weapon.apCost'
  | 'weapon.enhancementLevel'
  | 'status.stacks'
  | 'status.remainingTurns'
  | 'board.turn'
  | (string & {});

export type FormulaBinaryOp = '+' | '-' | '*' | '/';
export type FormulaUnaryFn = 'round' | 'floor' | 'ceil' | 'abs' | 'neg';
export type FormulaVariadicFn = 'min' | 'max';

export type FormulaExpr =
  | { readonly kind: 'const'; readonly value: number }
  | { readonly kind: 'var'; readonly path: FormulaVarPath }
  | {
      readonly kind: 'bin';
      readonly op: FormulaBinaryOp;
      readonly left: FormulaValue;
      readonly right: FormulaValue;
    }
  | { readonly kind: 'call1'; readonly fn: FormulaUnaryFn; readonly arg: FormulaValue }
  | {
      readonly kind: 'call2';
      readonly fn: FormulaVariadicFn;
      readonly args: readonly [FormulaValue, FormulaValue, ...FormulaValue[]];
    }
  | {
      readonly kind: 'clamp';
      readonly value: FormulaValue;
      readonly min: FormulaValue;
      readonly max: FormulaValue;
    };

export type FormulaValue = number | FormulaExpr;

export interface FormulaEvalScope {
  readonly self?: CombatActorSnapshot;
  readonly actor?: CombatActorSnapshot;
  readonly attacker?: CombatActorSnapshot;
  readonly target?: CombatActorSnapshot;
  readonly defender?: CombatActorSnapshot;
  readonly hero?: CombatActorSnapshot;
  readonly caster?: CombatActorSnapshot;
  readonly killer?: CombatActorSnapshot;
  readonly victim?: CombatActorSnapshot;
  readonly heroState?: HeroState;
  readonly effectiveBase?: BaseStats;
  readonly stacks?: number;
  readonly remainingTurns?: number;
  readonly turn?: number;
  readonly distance?: number;
  readonly baseDamage?: number;
  readonly incomingDamage?: number;
  readonly damageDealt?: number;
  readonly difficultyLevel?: number;
  readonly weaponApCost?: number;
  readonly weaponEnhancementLevel?: number;
  readonly vars?: Readonly<Record<string, number>>;
}

function getActorFromScope(
  role: ActorScopeRole,
  scope: FormulaEvalScope,
): CombatActorSnapshot | undefined {
  switch (role) {
    case 'self':
      return (
        scope.self ??
        scope.actor ??
        scope.attacker ??
        scope.defender ??
        scope.hero ??
        scope.caster ??
        scope.killer
      );
    case 'actor':
      return scope.actor ?? scope.self;
    case 'attacker':
      return scope.attacker;
    case 'target':
      return scope.target;
    case 'defender':
      return scope.defender;
    case 'hero':
      return scope.hero;
    case 'caster':
      return scope.caster;
    case 'killer':
      return scope.killer;
    case 'victim':
      return scope.victim;
  }
}

function resolveActorMetric(actor: CombatActorSnapshot, metric: string): number {
  if (metric === 'level') return actor.level;
  if (metric === 'currentHp') return actor.currentHp;
  if (metric === 'maxHp') return actor.maxHp;
  if (metric === 'hpRatio') return actor.maxHp > 0 ? actor.currentHp / actor.maxHp : 0;
  if (metric === 'currentMana') return actor.currentMana ?? 0;
  if (metric === 'maxMana') return actor.maxMana ?? 0;
  if (metric === 'manaRatio') {
    const maxM = actor.maxMana ?? 0;
    return maxM > 0 ? (actor.currentMana ?? 0) / maxM : 0;
  }
  if (metric.startsWith('baseStats.')) {
    const key = metric.slice('baseStats.'.length) as StatKey;
    return actor.baseStats[key] ?? 0;
  }
  if (metric.startsWith('derived.')) {
    const key = metric.slice('derived.'.length) as DerivedStatKey;
    return actor.derived[key] ?? 0;
  }
  return 0;
}

function resolveHeroStateMetric(
  hero: HeroState,
  metric: string,
  effectiveBase?: BaseStats,
): number {
  if (metric === 'level') return hero.level;
  if (metric === 'currentHp') return hero.currentHp;
  if (metric === 'currentMana') return hero.currentMana;
  if (metric.startsWith('baseStats.')) {
    const key = metric.slice('baseStats.'.length) as StatKey;
    return (effectiveBase ?? hero.baseStats)[key] ?? 0;
  }
  return 0;
}

/**
 * Rozwiązuje wartość zmiennej z zakresu ewaluacji formuły.
 */
export function resolveFormulaVar(path: string, scope: FormulaEvalScope): number {
  const customVal = scope.vars?.[path];
  if (customVal !== undefined && Number.isFinite(customVal)) {
    return customVal;
  }

  switch (path) {
    case 'stacks':
    case 'status.stacks':
      return scope.stacks ?? 0;
    case 'remainingTurns':
    case 'status.remainingTurns':
      return scope.remainingTurns ?? 0;
    case 'turn':
    case 'board.turn':
      return scope.turn ?? 0;
    case 'distance': {
      if (scope.distance !== undefined) return scope.distance;
      const a = scope.attacker ?? scope.caster ?? scope.actor ?? scope.self;
      const b = scope.target ?? scope.defender;
      if (a && b) {
        return Math.abs(a.pos.x - b.pos.x) + Math.abs(a.pos.y - b.pos.y);
      }
      return 0;
    }
    case 'baseDamage':
      return scope.baseDamage ?? 0;
    case 'incomingDamage':
      return scope.incomingDamage ?? 0;
    case 'damageDealt':
      return scope.damageDealt ?? 0;
    case 'difficultyLevel':
      return scope.difficultyLevel ?? 1;
    case 'weapon.apCost':
      return scope.weaponApCost ?? 0;
    case 'weapon.enhancementLevel':
      return scope.weaponEnhancementLevel ?? 0;
  }

  const dotIdx = path.indexOf('.');
  if (dotIdx > 0) {
    const role = path.slice(0, dotIdx) as ActorScopeRole;
    const metric = path.slice(dotIdx + 1);
    const actor = getActorFromScope(role, scope);
    if (actor) {
      const val = resolveActorMetric(actor, metric);
      return Number.isFinite(val) ? val : 0;
    }
    if ((role === 'hero' || role === 'self' || role === 'actor') && scope.heroState) {
      const val = resolveHeroStateMetric(scope.heroState, metric, scope.effectiveBase);
      return Number.isFinite(val) ? val : 0;
    }
  }

  return 0;
}

/**
 * Ewaluuje wyrażenie AST lub stałą liczbową bez użycia `eval` i z zabezpieczeniem przed dzieleniem przez zero.
 */
export function evaluateFormula(val: FormulaValue, scope: FormulaEvalScope = {}): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }

  let result: number;
  switch (val.kind) {
    case 'const':
      result = val.value;
      break;
    case 'var':
      result = resolveFormulaVar(val.path, scope);
      break;
    case 'bin': {
      const left = evaluateFormula(val.left, scope);
      const right = evaluateFormula(val.right, scope);
      switch (val.op) {
        case '+':
          result = left + right;
          break;
        case '-':
          result = left - right;
          break;
        case '*':
          result = left * right;
          break;
        case '/':
          result = right === 0 || !Number.isFinite(right) ? 0 : left / right;
          break;
      }
      break;
    }
    case 'call1': {
      const arg = evaluateFormula(val.arg, scope);
      switch (val.fn) {
        case 'round':
          result = Math.round(arg);
          break;
        case 'floor':
          result = Math.floor(arg);
          break;
        case 'ceil':
          result = Math.ceil(arg);
          break;
        case 'abs':
          result = Math.abs(arg);
          break;
        case 'neg':
          result = -arg;
          break;
      }
      break;
    }
    case 'call2': {
      const evaluated = val.args.map((a) => evaluateFormula(a, scope));
      result = val.fn === 'min' ? Math.min(...evaluated) : Math.max(...evaluated);
      break;
    }
    case 'clamp': {
      const v = evaluateFormula(val.value, scope);
      const a = evaluateFormula(val.min, scope);
      const b = evaluateFormula(val.max, scope);
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      result = Math.max(lo, Math.min(hi, v));
      break;
    }
  }

  if (!Number.isFinite(result)) {
    return 0;
  }
  return Object.is(result, -0) ? 0 : result;
}

function getBinPrecedence(op: FormulaBinaryOp): 1 | 2 {
  return op === '*' || op === '/' ? 2 : 1;
}

/**
 * Formatuje wartość formuły (liczbę lub AST) do czytelnej postaci napisowej.
 */
export function formatFormula(val: FormulaValue): string {
  if (typeof val === 'number') {
    return Object.is(val, -0) ? '0' : String(val);
  }
  switch (val.kind) {
    case 'const':
      return Object.is(val.value, -0) ? '0' : String(val.value);
    case 'var':
      return val.path;
    case 'bin': {
      const parentPrio = getBinPrecedence(val.op);
      const formatSide = (side: FormulaValue, isRight: boolean): string => {
        const s = formatFormula(side);
        if (typeof side !== 'number' && side.kind === 'bin') {
          const childPrio = getBinPrecedence(side.op);
          const needParens =
            childPrio < parentPrio ||
            (isRight && childPrio === parentPrio && (val.op === '-' || val.op === '/'));
          return needParens ? `(${s})` : s;
        }
        return s;
      };
      return `${formatSide(val.left, false)} ${val.op} ${formatSide(val.right, true)}`;
    }
    case 'call1': {
      const inner = formatFormula(val.arg);
      if (val.fn === 'neg') {
        const needsParens =
          (typeof val.arg === 'number' && val.arg < 0) ||
          (typeof val.arg !== 'number' && (val.arg.kind === 'bin' || val.arg.kind === 'call1' && val.arg.fn === 'neg'));
        return needsParens ? `-(${inner})` : `-${inner}`;
      }
      return `${val.fn}(${inner})`;
    }
    case 'call2':
      return `${val.fn}(${val.args.map(formatFormula).join(', ')})`;
    case 'clamp':
      return `clamp(${formatFormula(val.value)}, ${formatFormula(val.min)}, ${formatFormula(val.max)})`;
  }
}

type Token =
  | { readonly type: 'num'; readonly value: number }
  | { readonly type: 'ident'; readonly value: string }
  | { readonly type: 'op'; readonly value: '+' | '-' | '*' | '/' }
  | { readonly type: 'lparen' }
  | { readonly type: 'rparen' }
  | { readonly type: 'comma' };

function tokenizeFormula(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (ch === undefined) break;

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i += 1;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }

    if ((ch >= '0' && ch <= '9') || ch === '.') {
      const start = i;
      let seenDot = false;
      while (i < input.length) {
        const c = input[i];
        if (c === undefined) break;
        if (c >= '0' && c <= '9') {
          i += 1;
        } else if (c === '.' && !seenDot) {
          seenDot = true;
          i += 1;
        } else {
          break;
        }
      }
      const slice = input.slice(start, i);
      const parsed = Number(slice);
      if (!Number.isFinite(parsed) || slice === '.') {
        throw new Error(`Niepoprawny literał liczbowy "${slice}" w formule.`);
      }
      tokens.push({ type: 'num', value: parsed });
      continue;
    }

    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      const start = i;
      while (i < input.length) {
        const c = input[i];
        if (c === undefined) break;
        const isIdentChar =
          (c >= 'a' && c <= 'z') ||
          (c >= 'A' && c <= 'Z') ||
          (c >= '0' && c <= '9') ||
          c === '_' ||
          c === '.';
        if (isIdentChar) {
          i += 1;
        } else {
          break;
        }
      }
      const ident = input.slice(start, i);
      if (ident.endsWith('.')) {
        throw new Error(`Niepoprawna ścieżka zmiennej "${ident}" w formule.`);
      }
      tokens.push({ type: 'ident', value: ident });
      continue;
    }

    throw new Error(`Niespodziewany znak "${ch}" na pozycji ${i} w formule "${input}".`);
  }

  return tokens;
}

/**
 * Parsuje tekstową formułę arytmetyczną (arytmetyka `+ - * /`, funkcje `round/floor/ceil/abs/min/max/clamp` i ścieżki zmiennych) do AST `FormulaValue`.
 */
export function parseFormula(exprStr: string): FormulaValue {
  const tokens = tokenizeFormula(exprStr);
  if (tokens.length === 0) {
    throw new Error('Pusta formuła jest niedozwolona.');
  }

  let cursor = 0;
  const peek = (): Token | undefined => tokens[cursor];
  const consume = (): Token | undefined => {
    const t = tokens[cursor];
    cursor += 1;
    return t;
  };

  const parseAdditive = (): FormulaValue => {
    let left = parseMultiplicative();
    while (true) {
      const tok = peek();
      if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        consume();
        const right = parseMultiplicative();
        left = { kind: 'bin', op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  };

  const parseMultiplicative = (): FormulaValue => {
    let left = parseUnary();
    while (true) {
      const tok = peek();
      if (tok?.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        consume();
        const right = parseUnary();
        left = { kind: 'bin', op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): FormulaValue => {
    const tok = peek();
    if (tok?.type === 'op' && tok.value === '+') {
      consume();
      return parseUnary();
    }
    if (tok?.type === 'op' && tok.value === '-') {
      consume();
      const inner = parseUnary();
      if (typeof inner === 'number') {
        const negNum = -inner;
        return Object.is(negNum, -0) ? 0 : negNum;
      }
      return { kind: 'call1', fn: 'neg', arg: inner };
    }
    return parsePrimary();
  };

  const parseArgList = (): FormulaValue[] => {
    const args: FormulaValue[] = [];
    if (peek()?.type === 'rparen') {
      return args;
    }
    args.push(parseAdditive());
    while (peek()?.type === 'comma') {
      consume();
      args.push(parseAdditive());
    }
    return args;
  };

  const parsePrimary = (): FormulaValue => {
    const tok = consume();
    if (!tok) {
      throw new Error(`Nieoczekiwany koniec formuły "${exprStr}".`);
    }

    if (tok.type === 'num') {
      return tok.value;
    }

    if (tok.type === 'lparen') {
      const inner = parseAdditive();
      const closing = consume();
      if (closing?.type !== 'rparen') {
        throw new Error(`Brak zamykającego nawiasu ")" w formule "${exprStr}".`);
      }
      return inner;
    }

    if (tok.type === 'ident') {
      if (peek()?.type === 'lparen') {
        consume();
        const args = parseArgList();
        const closing = consume();
        if (closing?.type !== 'rparen') {
          throw new Error(`Brak zamykającego nawiasu ")" po argumentach funkcji "${tok.value}".`);
        }

        if (tok.value === 'round' || tok.value === 'floor' || tok.value === 'ceil' || tok.value === 'abs') {
          if (args.length !== 1 || args[0] === undefined) {
            throw new Error(`Funkcja "${tok.value}" wymaga dokładnie 1 argumentu.`);
          }
          return { kind: 'call1', fn: tok.value, arg: args[0] };
        }

        if (tok.value === 'min' || tok.value === 'max') {
          if (args.length < 2 || args[0] === undefined || args[1] === undefined) {
            throw new Error(`Funkcja "${tok.value}" wymaga co najmniej 2 argumentów.`);
          }
          const [a0, a1, ...rest] = args;
          return { kind: 'call2', fn: tok.value, args: [a0, a1, ...rest] };
        }

        if (tok.value === 'clamp') {
          if (args.length !== 3 || args[0] === undefined || args[1] === undefined || args[2] === undefined) {
            throw new Error('Funkcja "clamp" wymaga dokładnie 3 argumentów: clamp(val, min, max).');
          }
          return { kind: 'clamp', value: args[0], min: args[1], max: args[2] };
        }

        throw new Error(`Nieznana funkcja "${tok.value}" w formule.`);
      }

      return { kind: 'var', path: tok.value };
    }

    throw new Error(`Nieoczekiwany token w formule "${exprStr}".`);
  };

  const result = parseAdditive();
  if (cursor < tokens.length) {
    throw new Error(`Niespodziewane dodatkowe tokeny na końcu formuły "${exprStr}".`);
  }
  return result;
}
