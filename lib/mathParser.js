// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// A small recursive-descent math parser. No eval(), no Function().
//
//   expr    := term (('+' | '-') term)*
//   term    := unary (('*' | '/' | '÷' | '×' | 'mod' | implicit) unary)*
//   unary   := ('+' | '-') unary | power
//   power   := postfix ('^' unary)?           right-associative
//   postfix := primary ('!' | '%')*
//   primary := number | constant | func '(' args ')' | func primary | '(' expr ')' | '√' primary
//
// Percent rules, as on a pocket calculator:
//   200 + 10%   -> 220      200 - 10%  -> 180
//   200 * 10%   -> 20       15% of 200 / 15% de 200 -> 30

import {parseNumber} from './numbers.js';

const FUNCTIONS = {
    sqrt: Math.sqrt, raiz: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs,
    sin: Math.sin, sen: Math.sin, cos: Math.cos, tan: Math.tan, tg: Math.tan,
    asin: Math.asin, arcsen: Math.asin, acos: Math.acos, atan: Math.atan, arctg: Math.atan,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
    ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2, exp: Math.exp,
    round: Math.round, arredondar: Math.round, floor: Math.floor, ceil: Math.ceil, trunc: Math.trunc,
    min: Math.min, max: Math.max, fact: factorial, fatorial: factorial,
};

const CONSTANTS = {pi: Math.PI, 'π': Math.PI, e: Math.E, tau: 2 * Math.PI, phi: (1 + Math.sqrt(5)) / 2};

const OF_WORDS = new Set(['of', 'de', 'do', 'da']);

function factorial(n) {
    if (!Number.isInteger(n) || n < 0 || n > 170)
        return NaN;
    let r = 1;
    for (let i = 2; i <= n; i++)
        r *= i;
    return r;
}

class ParseError extends Error {}

function tokenize(src) {
    const tokens = [];
    // Decimal/grouping separators only count between digits, so "max(1, 2)"
    // keeps its argument separator.
    const re = /\s*(?:(\d+(?:[.,]\d+)*(?:[eE][+-]?\d+)?|[.,]\d+)|([A-Za-zπ][A-Za-z0-9π]*)|(\*\*|[-+*/^()%!×÷·√,;]))/y;
    const timesX = /\s*[xX](?=\s*[\d(.])/y;
    let pos = 0;
    while (pos < src.length) {
        if (/^\s*$/.test(src.slice(pos)))
            break;
        // "2x3" and "2 x 3" mean multiplication.
        const last = tokens[tokens.length - 1];
        timesX.lastIndex = pos;
        if (last && (last.type === 'num' || (last.type === 'op' && last.value === ')')) && timesX.exec(src)) {
            tokens.push({type: 'op', value: '*'});
            pos = timesX.lastIndex;
            continue;
        }
        re.lastIndex = pos;
        const m = re.exec(src);
        if (!m)
            throw new ParseError(`unexpected character at ${pos}`);
        pos = re.lastIndex;
        if (m[1] !== undefined) {
            tokens.push({type: 'num', value: m[1]});
        } else if (m[2] !== undefined) {
            tokens.push({type: 'id', value: m[2].toLowerCase()});
        } else {
            let v = m[3];
            if (v === '**')
                v = '^';
            else if (v === '×' || v === '·')
                v = '*';
            else if (v === '÷')
                v = '/';
            tokens.push({type: 'op', value: v});
        }
    }
    return tokens;
}

class Parser {
    constructor(tokens) {
        this.t = tokens;
        this.i = 0;
        this.ops = 0;   // counts real operations, to tell math from plain numbers
    }

    peek(o = 0) {
        return this.t[this.i + o];
    }

    isOp(v, o = 0) {
        const tk = this.peek(o);
        return tk?.type === 'op' && tk.value === v;
    }

    next() {
        return this.t[this.i++];
    }

    expect(v) {
        if (!this.isOp(v))
            throw new ParseError(`expected ${v}`);
        this.i++;
    }

    parse() {
        const v = this.expr();
        if (this.i < this.t.length)
            throw new ParseError('trailing input');
        return v.value;
    }

    // Values carry a `pct` flag so "200 + 10%" can be resolved by the caller.
    expr() {
        let left = this.term();
        while (this.isOp('+') || this.isOp('-')) {
            const op = this.next().value;
            const right = this.term();
            this.ops++;
            const r = right.pct ? left.value * right.value : right.value;
            left = {value: op === '+' ? left.value + r : left.value - r};
        }
        return left;
    }

    startsPrimary() {
        const tk = this.peek();
        if (!tk)
            return false;
        if (tk.type === 'num' || tk.type === 'id')
            return !(tk.type === 'id' && (OF_WORDS.has(tk.value) || tk.value === 'mod'));
        return tk.type === 'op' && (tk.value === '(' || tk.value === '√');
    }

    term() {
        let left = this.unary();
        for (;;) {
            let op;
            if (this.isOp('*') || this.isOp('/')) {
                op = this.next().value;
            } else if (this.peek()?.type === 'id' && this.peek().value === 'mod') {
                this.i++;
                op = 'mod';
            } else if (left.pct && this.peek()?.type === 'id' && OF_WORDS.has(this.peek().value)) {
                this.i++;      // "15% de 200"
                op = '*';
            } else if (this.startsPrimary()) {
                op = '*';      // implicit: 2(3+1), 2pi
            } else {
                break;
            }
            const right = this.unary();
            this.ops++;
            const a = left.value, b = right.value;
            if (op === '*')
                left = {value: a * b};
            else if (op === '/')
                left = {value: a / b};
            else
                left = {value: ((a % b) + b) % b};
        }
        return left;
    }

    unary() {
        if (this.isOp('-')) {
            this.i++;
            const v = this.unary();
            return {value: -v.value, pct: v.pct};
        }
        if (this.isOp('+')) {
            this.i++;
            return this.unary();
        }
        return this.power();
    }

    power() {
        const base = this.postfix();
        if (this.isOp('^')) {
            this.i++;
            const exp = this.unary();
            this.ops++;
            return {value: Math.pow(base.value, exp.value)};
        }
        return base;
    }

    postfix() {
        let v = this.primary();
        for (;;) {
            if (this.isOp('!')) {
                this.i++;
                this.ops++;
                v = {value: factorial(v.value)};
            } else if (this.isOp('%')) {
                this.i++;
                this.ops++;
                v = {value: v.value / 100, pct: true};
            } else {
                return v;
            }
        }
    }

    args() {
        this.expect('(');
        const list = [this.expr().value];
        while (this.isOp(',') || this.isOp(';')) {
            this.i++;
            list.push(this.expr().value);
        }
        this.expect(')');
        return list;
    }

    primary() {
        const tk = this.next();
        if (!tk)
            throw new ParseError('unexpected end');
        if (tk.type === 'num') {
            const n = parseNumber(tk.value.replace(/[eE].*$/, ''));
            const exp = /[eE]([+-]?\d+)$/.exec(tk.value);
            if (Number.isNaN(n))
                throw new ParseError('bad number');
            return {value: exp ? n * 10 ** Number(exp[1]) : n};
        }
        if (tk.type === 'op' && tk.value === '(') {
            const v = this.expr();
            this.expect(')');
            return v;
        }
        if (tk.type === 'op' && tk.value === '√') {
            this.ops++;
            return {value: Math.sqrt(this.postfix().value)};
        }
        if (tk.type === 'id') {
            if (tk.value in CONSTANTS)
                return {value: CONSTANTS[tk.value]};
            const fn = FUNCTIONS[tk.value];
            if (fn) {
                this.ops++;
                if (this.isOp('('))
                    return {value: fn(...this.args())};
                return {value: fn(this.postfix().value)};
            }
        }
        throw new ParseError(`unexpected ${tk.value}`);
    }
}

/**
 * Evaluate a math expression.
 *
 * @param {string} src
 * @returns {{value: number, isMath: boolean} | null}  null when it is not math
 */
export function evaluate(src) {
    if (!src || src.length > 300)
        return null;
    try {
        const tokens = tokenize(src);
        if (!tokens.length)
            return null;
        const p = new Parser(tokens);
        const value = p.parse();
        return {value, isMath: p.ops > 0};
    } catch (e) {
        if (e instanceof ParseError)
            return null;
        throw e;
    }
}
