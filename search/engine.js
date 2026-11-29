// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Runs a query against all providers:
//  - fast (in-memory) providers answer synchronously on every keystroke;
//  - slow providers (indexer, D-Bus) start after a short debounce, and the
//    previous query is cancelled as soon as a new key is typed;
//  - results are merged, ranked (score + learned usage), grouped by category,
//    and handed to the UI every time something new arrives.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {CATEGORY_ORDER} from './categories.js';
import {parseQuery, categoryAllowed, hasFilters} from './query.js';

const SLOW_DELAY_MS = 70;
const TOP_HIT_MIN_SCORE = 0.3;
const TOP_HIT_STICKINESS = 0.12;

/**
 * @typedef {object} View
 * @property {import('../providers/provider.js').Query} query
 * @property {object|null} topHit
 * @property {Array<{category: string, results: object[]}>} sections
 * @property {object[]} flat      topHit first, then every section in order
 * @property {boolean} complete   all providers answered
 */

export class SearchEngine {
    /**
     * @param {object} params
     * @param {import('../providers/provider.js').Provider[]} params.providers
     * @param {Gio.Settings} params.settings
     * @param {import('../lib/usage.js').UsageStore} params.usage
     * @param {(view: View) => void} params.onUpdate
     */
    constructor({providers, settings, usage, onUpdate}) {
        this._providers = providers;
        this._byId = new Map(providers.map(p => [p.id, p]));
        this._settings = settings;
        this._usage = usage;
        this._onUpdate = onUpdate;

        this._gen = 0;
        this._cancellable = null;
        this._slowTimerId = 0;
        this._results = new Map();
        this._pending = 0;
        this._query = null;
        this._topKey = null;

        this._disabled = new Set(settings.get_strv('disabled-providers'));
        this._maxPerCategory = settings.get_int('max-results-per-category');
        this._settingsIds = [
            settings.connect('changed::disabled-providers', () => {
                this._disabled = new Set(settings.get_strv('disabled-providers'));
            }),
            settings.connect('changed::max-results-per-category', () => {
                this._maxPerCategory = settings.get_int('max-results-per-category');
            }),
        ];
    }

    get query() {
        return this._query;
    }

    onOpen() {
        for (const p of this._providers) {
            if (this._isEnabled(p)) {
                try {
                    p.onOpen();
                } catch (e) {
                    console.warn(`Miralight: provider ${p.id} onOpen failed: ${e.message}`);
                }
            }
        }
    }

    /**
     * @param {string} raw
     */
    search(raw) {
        this._cancelPending();
        const gen = ++this._gen;
        const query = parseQuery(raw);
        this._query = query;
        this._results = new Map();
        this._pending = 0;

        if (!query.text && !hasFilters(query)) {
            this._topKey = null;
            this._emit(gen);
            return;
        }

        this._cancellable = new Gio.Cancellable();
        const slow = [];
        for (const p of this._providers) {
            if (!this._accepts(p, query))
                continue;
            if (p.fast)
                this._run(p, query, gen);
            else
                slow.push(p);
        }

        this._pending += slow.length;
        this._emit(gen);

        if (slow.length > 0) {
            this._slowTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SLOW_DELAY_MS, () => {
                this._slowTimerId = 0;
                this._pending -= slow.length;
                for (const p of slow)
                    this._run(p, query, gen);
                if (this._pending === 0)
                    this._emit(gen);
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    /**
     * Re-run the current query (e.g. after a provider got new data).
     */
    refresh() {
        if (this._query)
            this.search(this._query.raw);
    }

    /**
     * @param {object} result
     * @param {{reveal?: boolean}} [options]
     * @returns {boolean} true if the search box should close
     */
    activate(result, options = {}) {
        const provider = this._byId.get(result.providerId);
        if (!provider)
            return true;
        if (!result.noLearning && this._query)
            this._usage.record(result.key, this._query.text);
        try {
            return provider.activate(result, options) !== false;
        } catch (e) {
            console.warn(`Miralight: could not open "${result.title}": ${e.message}`);
            return true;
        }
    }

    /**
     * @param {object} result
     * @returns {string|null}
     */
    copyText(result) {
        const provider = this._byId.get(result.providerId);
        try {
            return provider?.copyText(result) ?? null;
        } catch (e) {
            console.warn(`Miralight: copy failed: ${e.message}`);
            return null;
        }
    }

    providerFor(result) {
        return this._byId.get(result.providerId) ?? null;
    }

    _isEnabled(p) {
        return !this._disabled.has(p.id) && p.available;
    }

    _accepts(p, query) {
        if (!this._isEnabled(p))
            return false;
        if (query.text.length < p.minLength && !(hasFilters(query) && p.acceptsFiltersOnly))
            return false;
        if (hasFilters(query)) {
            const cats = p.categories ?? [];
            if (!cats.some(c => categoryAllowed(query, c)))
                return false;
        }
        return true;
    }

    _run(p, query, gen) {
        let res;
        try {
            res = p.query(query, this._cancellable);
        } catch (e) {
            console.warn(`Miralight: provider ${p.id} failed: ${e.message}`);
            return;
        }
        if (!res || typeof res.then !== 'function') {
            this._store(p, res ?? []);
            return;
        }
        this._pending++;
        res.then(list => {
            if (gen === this._gen)
                this._store(p, list ?? []);
        }).catch(e => {
            if (!e?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED) && gen === this._gen)
                console.debug(`Miralight: provider ${p.id} failed: ${e?.message ?? e}`);
        }).finally(() => {
            if (gen !== this._gen)
                return;
            this._pending--;
            this._emit(gen);
        });
    }

    _store(p, list) {
        for (const r of list)
            r.providerId = p.id;
        this._results.set(p.id, list);
    }

    _emit(gen) {
        if (gen !== this._gen)
            return;
        this._onUpdate(this._merge());
    }

    _merge() {
        const query = this._query;
        const seen = new Set();
        const all = [];
        for (const list of this._results.values()) {
            for (const r of list) {
                if (seen.has(r.key) || !categoryAllowed(query, r.category))
                    continue;
                seen.add(r.key);
                r.finalScore = r.score + (r.noLearning ? 0 : this._usage.boost(r.key, query.norm));
                all.push(r);
            }
        }

        // Top Hit: best scoring result; keep the previous one while new
        // results trickle in unless something clearly better shows up.
        let top = null;
        let previous = null;
        for (const r of all) {
            if (r.noTopHit || r.score < TOP_HIT_MIN_SCORE)
                continue;
            if (!top || r.finalScore > top.finalScore)
                top = r;
            if (r.key === this._topKey)
                previous = r;
        }
        if (previous && top && top !== previous && top.finalScore < previous.finalScore + TOP_HIT_STICKINESS)
            top = previous;
        this._topKey = top?.key ?? null;

        const groups = new Map();
        for (const r of all) {
            if (r === top)
                continue;
            let g = groups.get(r.category);
            if (!g) {
                g = [];
                groups.set(r.category, g);
            }
            g.push(r);
        }

        const sections = [];
        const max = this._maxPerCategory;
        for (const [category, results] of groups) {
            results.sort((a, b) => b.finalScore - a.finalScore);
            sections.push({category, results: results.slice(0, category === 'web' ? 4 : max)});
        }
        sections.sort((a, b) =>
            (CATEGORY_ORDER.get(a.category) ?? 99) - (CATEGORY_ORDER.get(b.category) ?? 99));

        const flat = top ? [top] : [];
        for (const s of sections)
            flat.push(...s.results);

        return {query, topHit: top, sections, flat, complete: this._pending === 0};
    }

    _cancelPending() {
        if (this._slowTimerId) {
            GLib.source_remove(this._slowTimerId);
            this._slowTimerId = 0;
        }
        this._cancellable?.cancel();
        this._cancellable = null;
    }

    destroy() {
        this._cancelPending();
        this._gen++;
        for (const id of this._settingsIds)
            this._settings.disconnect(id);
        this._settingsIds = [];
        this._onUpdate = () => {};
    }
}
