// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Small, allocation-light fuzzy matcher used to rank names.
//
// Scores are in [0, 1]. Rough scale:
//   1.00        exact match
//   0.92-0.98   name starts with the query
//   0.82-0.88   a word starts with the query        ("code" -> "Visual Studio Code")
//   0.80        initials                            ("vsc"  -> "Visual Studio Code")
//   0.68        substring
//   0.38-0.62   ordered subsequence from a word start  ("ff" -> "Firefox")
//   0.29-0.37   one or two typos (5+ letters)       ("firfox" -> "Firefox")

import {normalize, splitWords, compact} from './text.js';

/**
 * Pre-compute everything needed to match against `text`.
 *
 * @param {string} text
 * @param {object} [options]
 * @param {boolean} [options.strict]  only prefix / word / substring matches
 *   (no initials, subsequence or typo tolerance). Use for secondary fields
 *   such as keywords, where loose matching produces noise.
 * @returns {{norm: string, compact: string, words: string[], initials: string, strict: boolean}}
 */
export function prepare(text, {strict = false} = {}) {
    const words = splitWords(text);
    const wordStarts = new Set();
    let pos = 0;
    for (const w of words) {
        wordStarts.add(pos);
        pos += w.length;
    }
    return {
        norm: normalize(text),
        compact: compact(text),
        words,
        wordStarts,
        initials: words.map(w => w[0]).join(''),
        strict,
    };
}

/**
 * Prepare a query once per keystroke.
 *
 * @param {string} text
 * @returns {{norm: string, compact: string, tokens: string[]}}
 */
export function prepareQuery(text) {
    const norm = normalize(text).trim().replace(/\s+/g, ' ');
    return {
        norm,
        compact: compact(text),
        tokens: norm.split(' ').filter(t => t.length > 0),
    };
}

function subsequence(q, field) {
    // Greedy left-to-right match that must begin at the start of a word;
    // rewards compact spans and matches that begin the name.
    const target = field.compact;
    let best = 0;
    for (const start of field.wordStarts) {
        if (target[start] !== q[0])
            continue;
        let ti = start + 1;
        for (let qi = 1; qi < q.length && ti > 0; qi++) {
            ti = target.indexOf(q[qi], ti);
            ti = ti < 0 ? -1 : ti + 1;
        }
        if (ti < 0)
            continue;
        const span = ti - start;
        if (span > q.length * 3)
            continue;
        const s = q.length / span + (start === 0 ? 0.4 : 0);
        if (s > best)
            best = s;
    }
    return best / 1.4;
}

// Optimal string alignment distance with an early exit above `max`.
function osa(a, b, max) {
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > max)
        return max + 1;
    let prev2 = null;
    let prev = new Array(lb + 1);
    for (let j = 0; j <= lb; j++)
        prev[j] = j;
    for (let i = 1; i <= la; i++) {
        const cur = new Array(lb + 1);
        cur[0] = i;
        let rowMin = cur[0];
        for (let j = 1; j <= lb; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
            if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
                v = Math.min(v, prev2[j - 2] + 1);
            cur[j] = v;
            if (v < rowMin)
                rowMin = v;
        }
        if (rowMin > max)
            return max + 1;
        prev2 = prev;
        prev = cur;
    }
    return prev[lb];
}

function typoScore(q, field) {
    if (q.length < 5)
        return 0;
    const max = q.length >= 8 ? 2 : 1;
    let best = max + 1;
    const candidates = field.words.length > 1 ? [field.compact, ...field.words] : [field.compact];
    for (const w of candidates) {
        // Compare against the prefix of the same length (and +/-1) so that
        // "fierf" still matches "firefox" while typing.
        for (const len of [q.length, q.length + 1, q.length - 1]) {
            if (len <= 0 || len > w.length + 1)
                continue;
            const d = osa(q, w.slice(0, len), max);
            if (d < best)
                best = d;
            if (best === 0)
                break;
        }
    }
    if (best > max)
        return 0;
    return 0.45 - 0.08 * best;
}

function scoreToken(q, field) {
    const norm = field.norm;
    if (!norm)
        return 0;
    if (norm === q)
        return 1;
    if (norm.startsWith(q))
        return 0.92 + 0.06 * (q.length / norm.length);

    const words = field.words;
    for (let i = 0; i < words.length; i++) {
        if (words[i].startsWith(q))
            return 0.82 + 0.06 * (q.length / words[i].length) - Math.min(i, 5) * 0.01;
    }
    if (field.strict)
        return q.length >= 3 && norm.includes(q) ? 0.6 : 0;
    if (q.length >= 2 && field.initials.startsWith(q))
        return 0.8;
    if (q.length >= 3 && norm.includes(q))
        return 0.68;
    if (q.length >= 2) {
        const s = subsequence(q, field);
        if (s > 0)
            return 0.38 + 0.24 * s;
    }
    if (q.length === 2 && norm.includes(q))
        return 0.45;
    return typoScore(q, field);
}

/**
 * Score a prepared query against a prepared field.
 *
 * @param {{norm: string, compact: string, tokens: string[]}} query
 * @param {ReturnType<typeof prepare>} field
 * @returns {number}
 */
export function score(query, field) {
    if (!field || !query.norm)
        return 0;
    const whole = scoreToken(query.norm, field);
    if (query.tokens.length < 2 || whole >= 0.8)
        return whole;
    // Multi-word query: every token must match somewhere.
    let min = 1;
    for (const t of query.tokens) {
        const s = scoreToken(t, field);
        if (s === 0)
            return whole;
        min = Math.min(min, s);
    }
    return Math.max(whole, min * 0.95);
}

/**
 * Best weighted score across several fields.
 *
 * @param {ReturnType<typeof prepareQuery>} query
 * @param {Array<[ReturnType<typeof prepare>, number]>} fields  [field, weight]
 * @returns {number}
 */
export function scoreFields(query, fields) {
    let best = 0;
    for (const [field, weight] of fields) {
        if (!field)
            continue;
        const s = score(query, field) * weight;
        if (s > best)
            best = s;
        if (best >= 1)
            break;
    }
    return best;
}
