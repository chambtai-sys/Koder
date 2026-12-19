'use strict';

/**
 * Spark 2.0 interpreter for Koder.
 *
 * Backward compatible with Spark 1.x:
 *   app "Name" / author "Name" / set x = "value" / print "text" / show x
 *   // and # comments
 *
 * New in 2.0:
 *   numbers, arithmetic (+ - * / %, parentheses, unary -), string concat
 *   with +, comparisons (== != < <= > >=), and/or/not, true/false,
 *   `if <cond>` ... `else` ... `end`, `repeat <n>` ... `end`,
 *   line-numbered errors, and step/iteration/output caps.
 */

class SparkError extends Error {
  constructor(message, line) {
    super(line ? `Spark error on line ${line}: ${message}` : `Spark error: ${message}`);
    this.name = 'SparkError';
    this.line = line || null;
  }
}

const DEFAULTS = {
  maxSteps: 50000,        // executed statements + loop iterations
  maxRepeat: 10000,       // iterations of a single repeat block
  maxOutputLines: 1000,   // print lines kept
};

// ---------------------------------------------------------------- tokenizer

function tokenizeExpression(source, line) {
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === ' ' || ch === '\t' || ch === '\r') { i++; continue; }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let value = '';
      i++;
      let closed = false;
      while (i < source.length) {
        const c = source[i];
        if (c === '\\' && i + 1 < source.length) {
          const esc = source[i + 1];
          value += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc;
          i += 2;
        } else if (c === quote) {
          closed = true;
          i++;
          break;
        } else {
          value += c;
          i++;
        }
      }
      if (!closed) throw new SparkError('Unterminated string literal', line);
      tokens.push({ type: 'string', value });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(source[i + 1] || ''))) {
      let num = '';
      while (i < source.length && /[0-9.]/.test(source[i])) num += source[i++];
      const value = Number(num);
      if (Number.isNaN(value)) throw new SparkError(`Invalid number "${num}"`, line);
      tokens.push({ type: 'number', value });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let name = '';
      while (i < source.length && /[A-Za-z0-9_]/.test(source[i])) name += source[i++];
      tokens.push({ type: 'identifier', value: name });
      continue;
    }
    const two = source.slice(i, i + 2);
    if (['==', '!=', '<=', '>='].includes(two)) {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if ('+-*/%()<>='.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    throw new SparkError(`Unexpected character "${ch}"`, line);
  }
  tokens.push({ type: 'eof', value: null });
  return tokens;
}

// ------------------------------------------------------- expression parser
// Precedence: or < and < comparison < additive < multiplicative < unary < atom

class ExpressionParser {
  constructor(tokens, line) {
    this.tokens = tokens;
    this.pos = 0;
    this.line = line;
  }
  peek() { return this.tokens[this.pos]; }
  next() { return this.tokens[this.pos++]; }
  expectOp(op) {
    const t = this.next();
    if (t.type !== 'op' || t.value !== op) {
      throw new SparkError(`Expected "${op}"`, this.line);
    }
  }
  parse() {
    const node = this.parseOr();
    if (this.peek().type !== 'eof') {
      throw new SparkError(`Unexpected "${this.peek().value}" after expression`, this.line);
    }
    return node;
  }
  parseOr() {
    let left = this.parseAnd();
    while (this.peek().type === 'identifier' && this.peek().value === 'or') {
      this.next();
      left = { kind: 'binary', op: 'or', left, right: this.parseAnd(), line: this.line };
    }
    return left;
  }
  parseAnd() {
    let left = this.parseComparison();
    while (this.peek().type === 'identifier' && this.peek().value === 'and') {
      this.next();
      left = { kind: 'binary', op: 'and', left, right: this.parseComparison(), line: this.line };
    }
    return left;
  }
  parseComparison() {
    let left = this.parseAdditive();
    while (this.peek().type === 'op' && ['==', '!=', '<', '<=', '>', '>='].includes(this.peek().value)) {
      const op = this.next().value;
      left = { kind: 'binary', op, left, right: this.parseAdditive(), line: this.line };
    }
    return left;
  }
  parseAdditive() {
    let left = this.parseMultiplicative();
    while (this.peek().type === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.next().value;
      left = { kind: 'binary', op, left, right: this.parseMultiplicative(), line: this.line };
    }
    return left;
  }
  parseMultiplicative() {
    let left = this.parseUnary();
    while (this.peek().type === 'op' && ['*', '/', '%'].includes(this.peek().value)) {
      const op = this.next().value;
      left = { kind: 'binary', op, left, right: this.parseUnary(), line: this.line };
    }
    return left;
  }
  parseUnary() {
    const t = this.peek();
    if (t.type === 'op' && t.value === '-') {
      this.next();
      return { kind: 'unary', op: '-', operand: this.parseUnary(), line: this.line };
    }
    if (t.type === 'identifier' && t.value === 'not') {
      this.next();
      return { kind: 'unary', op: 'not', operand: this.parseUnary(), line: this.line };
    }
    return this.parseAtom();
  }
  parseAtom() {
    const t = this.next();
    if (t.type === 'number' || t.type === 'string') {
      return { kind: 'literal', value: t.value, line: this.line };
    }
    if (t.type === 'identifier') {
      if (t.value === 'true') return { kind: 'literal', value: true, line: this.line };
      if (t.value === 'false') return { kind: 'literal', value: false, line: this.line };
      return { kind: 'variable', name: t.value, line: this.line };
    }
    if (t.type === 'op' && t.value === '(') {
      const node = this.parseOr();
      this.expectOp(')');
      return node;
    }
    throw new SparkError(
      t.type === 'eof' ? 'Expected a value but reached end of line' : `Unexpected "${t.value}"`,
      this.line
    );
  }
}

function parseExpression(source, line) {
  return new ExpressionParser(tokenizeExpression(source, line), line).parse();
}

// ------------------------------------------------------------ line parsing

function stripComment(rawLine) {
  // Remove // or # comments that are outside string literals.
  let inString = null;
  for (let i = 0; i < rawLine.length; i++) {
    const ch = rawLine[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === inString) inString = null;
      continue;
    }
    if (ch === '"' || ch === "'") inString = ch;
    else if (ch === '#') return rawLine.slice(0, i);
    else if (ch === '/' && rawLine[i + 1] === '/') return rawLine.slice(0, i);
  }
  return rawLine;
}

function parseProgram(code) {
  const rawLines = String(code).split(/\r?\n/);
  const root = [];
  // Stack of blocks: { kind: 'if'|'repeat', node, inElse }
  const stack = [];
  const currentBody = () => {
    if (stack.length === 0) return root;
    const top = stack[stack.length - 1];
    return top.kind === 'if' && top.inElse ? top.node.elseBody : top.node.body;
  };

  rawLines.forEach((raw, index) => {
    const line = index + 1;
    const text = stripComment(raw).trim();
    if (!text) return;

    const keywordMatch = text.match(/^([A-Za-z_][A-Za-z0-9_]*)\b\s*(.*)$/);
    if (!keywordMatch) throw new SparkError(`Cannot parse statement "${text}"`, line);
    const keyword = keywordMatch[1].toLowerCase();
    const rest = keywordMatch[2].trim();

    switch (keyword) {
      case 'app':
      case 'author': {
        if (!rest) throw new SparkError(`"${keyword}" needs a name, e.g. ${keyword} "My App"`, line);
        currentBody().push({ kind: keyword, expr: parseExpression(rest, line), line });
        break;
      }
      case 'set': {
        const m = rest.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
        if (!m) throw new SparkError('Expected: set <variable> = <value>', line);
        currentBody().push({ kind: 'set', name: m[1], expr: parseExpression(m[2], line), line });
        break;
      }
      case 'print': {
        if (!rest) throw new SparkError('"print" needs a value, e.g. print "hello"', line);
        // Spark 1.x compatibility: `print some words` printed the raw text.
        if (/^[A-Za-z_][A-Za-z0-9_]*(\s+[A-Za-z_][A-Za-z0-9_]*)+$/.test(rest) &&
            !/\b(and|or|not|true|false)\b/.test(rest)) {
          currentBody().push({ kind: 'print', expr: { kind: 'literal', value: rest, line }, line });
        } else {
          currentBody().push({ kind: 'print', expr: parseExpression(rest, line), line });
        }
        break;
      }
      case 'show': {
        if (!rest) throw new SparkError('"show" needs a variable, e.g. show counter', line);
        currentBody().push({ kind: 'show', label: rest, expr: parseExpression(rest, line), line });
        break;
      }
      case 'if': {
        if (!rest) throw new SparkError('"if" needs a condition, e.g. if counter > 10', line);
        const node = {
          kind: 'if',
          condition: parseExpression(rest.replace(/\s+then$/, ''), line),
          body: [],
          elseBody: [],
          line,
        };
        currentBody().push(node);
        stack.push({ kind: 'if', node, inElse: false });
        break;
      }
      case 'else': {
        const top = stack[stack.length - 1];
        if (!top || top.kind !== 'if' || top.inElse) {
          throw new SparkError('"else" without a matching "if"', line);
        }
        top.inElse = true;
        break;
      }
      case 'repeat': {
        if (!rest) throw new SparkError('"repeat" needs a count, e.g. repeat 3', line);
        const node = {
          kind: 'repeat',
          count: parseExpression(rest.replace(/\s+times$/, ''), line),
          body: [],
          line,
        };
        currentBody().push(node);
        stack.push({ kind: 'repeat', node, inElse: false });
        break;
      }
      case 'end': {
        if (stack.length === 0) throw new SparkError('"end" without a matching "if" or "repeat"', line);
        stack.pop();
        break;
      }
      default:
        throw new SparkError(
          `Unknown statement "${keyword}". Expected app, author, set, print, show, if, else, repeat or end`,
          line
        );
    }
  });

  if (stack.length > 0) {
    const open = stack[stack.length - 1];
    throw new SparkError(`Missing "end" for the "${open.kind}" block opened here`, open.node.line);
  }
  return root;
}

// ---------------------------------------------------------------- execution

function formatValue(value) {
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (Number.isInteger(value)) return String(value);
    return String(Math.round(value * 1e10) / 1e10);
  }
  return String(value);
}

function truthy(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  return value !== '' && value !== 'false';
}

function evaluate(node, env) {
  switch (node.kind) {
    case 'literal':
      return node.value;
    case 'variable': {
      if (!Object.prototype.hasOwnProperty.call(env.variables, node.name)) {
        throw new SparkError(`Undefined variable "${node.name}"`, node.line);
      }
      return env.variables[node.name];
    }
    case 'unary': {
      const v = evaluate(node.operand, env);
      if (node.op === 'not') return !truthy(v);
      if (typeof v !== 'number') {
        throw new SparkError(`Cannot negate a ${typeof v} ("${formatValue(v)}")`, node.line);
      }
      return -v;
    }
    case 'binary': {
      if (node.op === 'and') {
        return truthy(evaluate(node.left, env)) && truthy(evaluate(node.right, env));
      }
      if (node.op === 'or') {
        return truthy(evaluate(node.left, env)) || truthy(evaluate(node.right, env));
      }
      const left = evaluate(node.left, env);
      const right = evaluate(node.right, env);
      switch (node.op) {
        case '+':
          if (typeof left === 'string' || typeof right === 'string') {
            return formatValue(left) + formatValue(right);
          }
          return numeric(left, right, node, (a, b) => a + b);
        case '-': return numeric(left, right, node, (a, b) => a - b);
        case '*': return numeric(left, right, node, (a, b) => a * b);
        case '/':
          if (right === 0) throw new SparkError('Division by zero', node.line);
          return numeric(left, right, node, (a, b) => a / b);
        case '%':
          if (right === 0) throw new SparkError('Division by zero (modulo)', node.line);
          return numeric(left, right, node, (a, b) => a % b);
        case '==': return valuesEqual(left, right);
        case '!=': return !valuesEqual(left, right);
        case '<': case '<=': case '>': case '>=': {
          if (typeof left === 'number' && typeof right === 'number') {
            return compare(left, right, node.op);
          }
          return compare(formatValue(left), formatValue(right), node.op);
        }
        default:
          throw new SparkError(`Unknown operator "${node.op}"`, node.line);
      }
    }
    default:
      throw new SparkError(`Cannot evaluate "${node.kind}"`, node.line);
  }
}

function numeric(left, right, node, fn) {
  if (typeof left !== 'number' || typeof right !== 'number') {
    throw new SparkError(
      `Operator "${node.op}" needs numbers, got "${formatValue(left)}" and "${formatValue(right)}"`,
      node.line
    );
  }
  return fn(left, right);
}

function valuesEqual(a, b) {
  if (typeof a === typeof b) return a === b;
  // Spark 1.x stored everything as strings, so "42" == 42 should hold.
  return formatValue(a) === formatValue(b);
}

function compare(a, b, op) {
  if (op === '<') return a < b;
  if (op === '<=') return a <= b;
  if (op === '>') return a > b;
  return a >= b;
}

function runSpark(code, options = {}) {
  const limits = { ...DEFAULTS, ...options };
  const program = parseProgram(code);
  const env = {
    appName: 'Untitled Spark Micro App',
    author: 'Anonymous',
    variables: {},
    shown: [],
    stdout: [],
    steps: 0,
    outputTruncated: false,
  };

  const step = (line) => {
    env.steps++;
    if (env.steps > limits.maxSteps) {
      throw new SparkError(
        `Step limit exceeded (${limits.maxSteps}). Possible infinite or oversized loop.`,
        line
      );
    }
  };

  const execBlock = (statements) => {
    for (const stmt of statements) {
      step(stmt.line);
      switch (stmt.kind) {
        case 'app':
          env.appName = formatValue(evaluate(stmt.expr, env));
          break;
        case 'author':
          env.author = formatValue(evaluate(stmt.expr, env));
          break;
        case 'set':
          env.variables[stmt.name] = evaluate(stmt.expr, env);
          break;
        case 'print': {
          if (env.stdout.length < limits.maxOutputLines) {
            env.stdout.push(formatValue(evaluate(stmt.expr, env)));
          } else {
            env.outputTruncated = true;
            evaluate(stmt.expr, env); // still surface errors
          }
          break;
        }
        case 'show': {
          const value = evaluate(stmt.expr, env);
          const existing = env.shown.find((s) => s.name === stmt.label);
          if (existing) existing.value = value;
          else env.shown.push({ name: stmt.label, value });
          break;
        }
        case 'if': {
          const branch = truthy(evaluate(stmt.condition, env)) ? stmt.body : stmt.elseBody;
          execBlock(branch);
          break;
        }
        case 'repeat': {
          const countValue = evaluate(stmt.count, env);
          if (typeof countValue !== 'number' || Number.isNaN(countValue)) {
            throw new SparkError(
              `"repeat" needs a number, got "${formatValue(countValue)}"`, stmt.line
            );
          }
          const count = Math.floor(countValue);
          if (count < 0) throw new SparkError('"repeat" count cannot be negative', stmt.line);
          if (count > limits.maxRepeat) {
            throw new SparkError(
              `"repeat" count ${count} exceeds the limit of ${limits.maxRepeat} iterations`,
              stmt.line
            );
          }
          for (let i = 0; i < count; i++) {
            step(stmt.line);
            execBlock(stmt.body);
          }
          break;
        }
        default:
          throw new SparkError(`Unknown statement "${stmt.kind}"`, stmt.line);
      }
    }
  };

  execBlock(program);

  const lines = [];
  lines.push('⚡ ================================================== ⚡');
  lines.push(`   MICRO APP: ${env.appName.toUpperCase()}`);
  lines.push(`   DEVELOPER: ${env.author}`);
  lines.push('⚡ ================================================== ⚡');
  lines.push('');
  lines.push('--- [APP STAGE OUTPUT] ---');
  if (env.stdout.length > 0) {
    for (const l of env.stdout) lines.push(` > ${l}`);
  } else {
    lines.push(' (No standard output logs)');
  }
  if (env.outputTruncated) {
    lines.push(` > [Koder] Output truncated at ${limits.maxOutputLines} lines.`);
  }
  lines.push('');
  lines.push('--- [ACTIVE MICRO APP STATE] ---');
  if (env.shown.length > 0) {
    for (const s of env.shown) {
      lines.push(` [Rendered Widget] 📦 ${s.name} : ${formatValue(s.value)}`);
    }
  } else {
    lines.push(' (No active micro app widgets rendered)');
  }
  lines.push('');
  lines.push('⚡ ================================================== ⚡');
  lines.push('   Execution: Success | Status: Stable / Active');

  return {
    appName: env.appName,
    author: env.author,
    variables: { ...env.variables },
    shown: env.shown.map((s) => ({ name: s.name, value: s.value })),
    stdout: [...env.stdout],
    output: lines.join('\n'),
    steps: env.steps,
  };
}

module.exports = { runSpark, parseProgram, SparkError, formatValue };
