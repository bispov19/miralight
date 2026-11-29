// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Remembers which results the user opens, so ranking learns over time:
//  - frequency and recency per item
//  - which item was chosen for a given query ("ff" -> Firefox)
// Stored only on this computer, in ~/.local/share/miralight/usage.json.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {normalize} from './text.js';

Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');
Gio._promisify(Gio.File.prototype, 'replace_contents_bytes_async', 'replace_contents_finish');

const MAX_ITEMS = 600;
const MAX_QUERIES = 600;
const SAVE_DELAY_S = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export class UsageStore {
    constructor() {
        this._dir = GLib.build_filenamev([GLib.get_user_data_dir(), 'miralight']);
        this._file = Gio.File.new_for_path(GLib.build_filenamev([this._dir, 'usage.json']));
        this._items = new Map();    // key -> {c: count, t: lastUsedMs}
        this._queries = new Map();  // normalized query -> Map(key -> count)
        this._saveId = 0;
        this._cancellable = new Gio.Cancellable();
    }

    async load() {
        try {
            const [bytes] = await this._file.load_contents_async(this._cancellable);
            const data = JSON.parse(new TextDecoder().decode(bytes));
            for (const [k, v] of Object.entries(data.items ?? {}))
                this._items.set(k, v);
            for (const [q, m] of Object.entries(data.queries ?? {}))
                this._queries.set(q, new Map(Object.entries(m)));
        } catch (e) {
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND) &&
                !e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                console.debug(`Miralight: could not read usage data: ${e.message}`);
        }
    }

    /**
     * @param {string} key  result key
     * @param {string} query  text typed when the item was chosen
     */
    record(key, query) {
        const now = Date.now();
        const it = this._items.get(key) ?? {c: 0, t: 0};
        it.c += 1;
        it.t = now;
        this._items.delete(key);   // keep Map in recency order
        this._items.set(key, it);

        for (const q of this._queryKeys(query)) {
            let m = this._queries.get(q);
            if (!m) {
                m = new Map();
            } else {
                this._queries.delete(q);
            }
            m.set(key, (m.get(key) ?? 0) + 1);
            this._queries.set(q, m);
        }
        this._prune();
        this._scheduleSave();
    }

    /**
     * Ranking bonus in [0, ~0.45].
     *
     * @param {string} key
     * @param {string} normQuery  already normalized query
     * @returns {number}
     */
    boost(key, normQuery) {
        let b = 0;
        const it = this._items.get(key);
        if (it) {
            const freq = Math.min(1, Math.log2(1 + it.c) / 6);
            const ageDays = (Date.now() - it.t) / DAY_MS;
            const recency = Math.exp(-ageDays / 7);
            b += 0.1 * freq + 0.07 * recency;
        }
        if (normQuery) {
            const exact = this._queries.get(normQuery);
            if (exact?.has(key)) {
                b += 0.28 * this._share(exact, key);
            } else {
                const prefix = this._queries.get(`^${normQuery.slice(0, 2)}`);
                if (prefix?.has(key))
                    b += 0.1 * this._share(prefix, key);
            }
        }
        return b;
    }

    clear() {
        this._items.clear();
        this._queries.clear();
        this._scheduleSave();
    }

    _share(map, key) {
        let total = 0;
        for (const v of map.values())
            total += v;
        return total ? map.get(key) / total : 0;
    }

    _queryKeys(query) {
        const n = normalize(query).trim();
        if (!n || n.length > 40)
            return [];
        return [n, `^${n.slice(0, 2)}`];
    }

    _prune() {
        while (this._items.size > MAX_ITEMS)
            this._items.delete(this._items.keys().next().value);
        while (this._queries.size > MAX_QUERIES)
            this._queries.delete(this._queries.keys().next().value);
    }

    _scheduleSave() {
        if (this._saveId)
            return;
        this._saveId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, SAVE_DELAY_S, () => {
            this._saveId = 0;
            this._save().catch(e => console.debug(`Miralight: could not save usage data: ${e.message}`));
            return GLib.SOURCE_REMOVE;
        });
    }

    _serialize() {
        const queries = {};
        for (const [q, m] of this._queries)
            queries[q] = Object.fromEntries(m);
        return JSON.stringify({version: 1, items: Object.fromEntries(this._items), queries});
    }

    async _save() {
        GLib.mkdir_with_parents(this._dir, 0o700);
        const bytes = new GLib.Bytes(new TextEncoder().encode(this._serialize()));
        await this._file.replace_contents_bytes_async(bytes, null, false,
            Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION, null);
    }

    destroy() {
        this._cancellable.cancel();
        if (this._saveId) {
            GLib.source_remove(this._saveId);
            this._saveId = 0;
            // Flush pending changes; the write finishes on its own after we return.
            this._save().catch(() => {});
        }
    }
}
