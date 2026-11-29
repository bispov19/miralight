// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Locale-aware number parsing and formatting.
//
// Accepts both "2.5" and "2,5". When both separators appear, the last one is
// the decimal separator ("1.234,5" and "1,234.5" are both 1234.5). A single
// separator followed by exactly three digits and repeated ("1.000.000") is
// treated as grouping.

let _locale = null;

/** @returns {string|undefined} BCP-47 locale from the environment */
export function locale() {
    if (_locale !== null)
        return _locale || undefined;
    try {
        _locale = new Intl.NumberFormat().resolvedOptions().locale;
    } catch {
        _locale = '';
    }
    return _locale || undefined;
}

/**
 * @param {string} s
 * @returns {number} NaN when not a number
 */
export function parseNumber(s) {
    let t = s.trim().replace(/[\s  _]/g, '');
    if (!/^[+-]?(\d[\d.,]*|[.,]\d+)$/.test(t))
        return NaN;
    const lastDot = t.lastIndexOf('.');
    const lastComma = t.lastIndexOf(',');
    if (lastDot >= 0 && lastComma >= 0) {
        const dec = lastDot > lastComma ? '.' : ',';
        const group = dec === '.' ? ',' : '.';
        t = t.split(group).join('').replace(dec, '.');
    } else if (lastComma >= 0 || lastDot >= 0) {
        const sep = lastComma >= 0 ? ',' : '.';
        const parts = t.split(sep);
        if (parts.length > 2 && parts.slice(1).every(p => p.length === 3))
            t = parts.join('');
        else if (parts.length > 2)
            return NaN;
        else
            t = t.replace(sep, '.');
    }
    return Number(t);
}

/**
 * Format for display with the user's locale ("1.234,5").
 *
 * @param {number} n
 * @param {object} [options]
 * @param {number} [options.digits]  maximum significant digits
 * @returns {string}
 */
export function formatNumber(n, {digits = 12} = {}) {
    if (!Number.isFinite(n))
        return String(n);
    const abs = Math.abs(n);
    if (abs !== 0 && (abs >= 1e15 || abs < 1e-6))
        return n.toExponential(Math.min(digits, 10) - 1).replace(/\.?0+e/, 'e');
    return new Intl.NumberFormat(locale(), {maximumSignificantDigits: digits}).format(n);
}

/**
 * Format for copying: locale decimal separator, no grouping ("1234,5").
 *
 * @param {number} n
 * @param {number} [digits]
 * @returns {string}
 */
export function formatPlain(n, digits = 15) {
    if (!Number.isFinite(n))
        return String(n);
    const abs = Math.abs(n);
    if (abs !== 0 && (abs >= 1e15 || abs < 1e-6))
        return n.toExponential(Math.min(digits, 15) - 1).replace(/\.?0+e/, 'e');
    return new Intl.NumberFormat(locale(), {maximumSignificantDigits: digits, useGrouping: false}).format(n);
}

/**
 * Format money ("R$ 512,30").
 *
 * @param {number} n
 * @param {string} currency  ISO 4217 code
 * @returns {string}
 */
export function formatMoney(n, currency) {
    try {
        return new Intl.NumberFormat(locale(), {style: 'currency', currency}).format(n);
    } catch {
        return `${formatNumber(n, {digits: 10})} ${currency}`;
    }
}
