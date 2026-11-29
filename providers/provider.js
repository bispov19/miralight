// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// The common contract every result provider follows. To add a new kind of
// result, subclass Provider in providers/<name>.js and list it in
// extension.js. Nothing else needs to change.

/**
 * @typedef {object} Result
 * @property {string} key        Stable unique id ("app:firefox.desktop", "file:file:///...").
 *                               Used for selection tracking and usage learning.
 * @property {string} category   Category id from search/categories.js.
 * @property {string} title
 * @property {string} [subtitle] Path, type or other secondary text.
 * @property {import('gi://Gio').default.Icon} [gicon]
 * @property {string} [iconName] Used when there is no gicon.
 * @property {number} score      Relevance in [0, 1] before usage learning.
 * @property {boolean} [noTopHit]   Never promote this result to Top Hit.
 * @property {boolean} [noLearning] Do not record usage for this result.
 * @property {string} [uri]      For files: the file URI (enables reveal / copy path / preview).
 * @property {string} [mime]
 * @property {*} [data]          Provider-private payload.
 */

/**
 * @typedef {object} Query
 * @property {string} text      Raw text typed (filters removed).
 * @property {string} norm      Normalized text (lowercase, no accents).
 * @property {{norm: string, compact: string, tokens: string[]}} fuzzy  Prepared for lib/fuzzy.js.
 * @property {object} filters   Parsed filters (kind:, in:), see search/query.js.
 */

export class Provider {
    /**
     * @param {object} ctx  shared context: {settings, usage, extension}
     */
    constructor(ctx) {
        this.ctx = ctx;
    }

    /** Unique id, also used in the disabled-providers setting. */
    get id() {
        throw new Error('Provider.id not implemented');
    }

    /**
     * Fast providers answer from memory and run on every keystroke without
     * delay. Slow providers (indexer, D-Bus) are debounced and cancelled.
     */
    get fast() {
        return true;
    }

    /** Minimum query length (after filters are removed). */
    get minLength() {
        return 1;
    }

    /** Whether the provider is usable right now (e.g. the service exists). */
    get available() {
        return true;
    }

    /** Called once when the extension is enabled. May be async. */
    enable() {}

    /** Called once when the extension is disabled. Must release everything. */
    destroy() {}

    /** Called each time the search box opens; good place to refresh cheap caches. */
    onOpen() {}

    /**
     * @param {Query} _query
     * @param {import('gi://Gio').default.Cancellable} _cancellable
     * @returns {Result[] | Promise<Result[]>}
     */
    query(_query, _cancellable) {
        return [];
    }

    /**
     * Open the result.
     *
     * @param {Result} _result
     * @param {{reveal?: boolean}} _options  reveal: Ctrl+Enter (show in folder)
     * @returns {boolean|void} return false to keep the search box open
     */
    activate(_result, _options) {}

    /**
     * Text placed on the clipboard by Ctrl+C.
     *
     * @param {Result} result
     * @returns {string|null}
     */
    copyText(result) {
        return result.title ?? null;
    }
}
