// SPDX-License-Identifier: GPL-2.0-or-later
// Text helpers shared by providers and the UI. No Shell imports here, so
// these modules can also be loaded by tests running in plain gjs.

const MARKS = /\p{M}+/gu;
const NON_WORD = /[^\p{L}\p{N}]+/gu;

/**
 * Lowercase and remove accents: "Configurações" -> "configuracoes".
 *
 * @param {string} s
 * @returns {string}
 */
export function normalize(s) {
    if (!s)
        return '';
    return s.normalize('NFD').replace(MARKS, '').toLowerCase();
}

/**
 * Split a label into words, also breaking camelCase and digits:
 * "LibreOffice Writer" -> ["libre", "office", "writer"].
 *
 * @param {string} s
 * @returns {string[]}
 */
export function splitWords(s) {
    if (!s)
        return [];
    return s
        .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
        .replace(/(\p{L})(\p{N})/gu, '$1 $2')
        .split(NON_WORD)
        .map(normalize)
        .filter(w => w.length > 0);
}

/**
 * @param {string} s
 * @returns {string}
 */
export function compact(s) {
    return normalize(s).replace(NON_WORD, '');
}

/**
 * Replace the home directory with "~" for display.
 *
 * @param {string} path
 * @param {string} home
 * @returns {string}
 */
export function tildify(path, home) {
    if (home && (path === home || path.startsWith(`${home}/`)))
        return `~${path.slice(home.length)}`;
    return path;
}
