// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Installed applications (including Flatpak), indexed in memory once and
// refreshed in the background when the set of installed apps changes.

import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import {Provider} from './provider.js';
import {prepare, scoreFields} from '../lib/fuzzy.js';

const REBUILD_DELAY_MS = 500;

export class AppsProvider extends Provider {
    get id() {
        return 'apps';
    }

    get categories() {
        return ['apps'];
    }

    enable() {
        this._appSystem = Shell.AppSystem.get_default();
        this._index = [];
        this._usageRank = new Map();
        this._rebuildId = 0;
        this._installedId = this._appSystem.connect('installed-changed', () => this._scheduleRebuild());
        this._rebuild();
    }

    destroy() {
        if (this._installedId)
            this._appSystem.disconnect(this._installedId);
        this._installedId = 0;
        if (this._rebuildId)
            GLib.source_remove(this._rebuildId);
        this._rebuildId = 0;
        this._index = [];
        this._usageRank.clear();
        this._appSystem = null;
    }

    onOpen() {
        // Shell tracks how much each app is used; refresh our rank snapshot.
        const most = Shell.AppUsage.get_default().get_most_used();
        this._usageRank.clear();
        most.forEach((app, i) => this._usageRank.set(app.get_id(), i));
    }

    _scheduleRebuild() {
        if (this._rebuildId)
            return;
        this._rebuildId = GLib.timeout_add(GLib.PRIORITY_LOW, REBUILD_DELAY_MS, () => {
            this._rebuildId = 0;
            this._rebuild();
            return GLib.SOURCE_REMOVE;
        });
    }

    _rebuild() {
        const index = [];
        for (const info of this._appSystem.get_installed()) {
            try {
                if (!info.should_show())
                    continue;
                const id = info.get_id();
                const name = info.get_name() ?? id;
                const generic = info.get_generic_name?.() ?? '';
                const keywords = info.get_keywords?.() ?? [];
                const exec = GLib.path_get_basename(info.get_executable() ?? '');
                const idBase = id.replace(/\.desktop$/, '').split('.').pop();
                index.push({
                    id,
                    name,
                    generic,
                    info,
                    fields: [
                        [prepare(name), 1.0],
                        generic ? [prepare(generic, {strict: true}), 0.74] : null,
                        keywords.length ? [prepare(keywords.join(' '), {strict: true}), 0.7] : null,
                        exec ? [prepare(exec, {strict: true}), 0.72] : null,
                        [prepare(idBase, {strict: true}), 0.7],
                    ].filter(Boolean),
                });
            } catch (e) {
                console.debug(`Miralight: skipping app: ${e.message}`);
            }
        }
        this._index = index;
    }

    query(query) {
        const results = [];
        for (const entry of this._index) {
            let s = scoreFields(query.fuzzy, entry.fields);
            if (s <= 0)
                continue;
            const rank = this._usageRank.get(entry.id);
            if (rank !== undefined)
                s += 0.08 * (1 - Math.min(rank, 40) / 40);
            results.push({
                key: `app:${entry.id}`,
                category: 'apps',
                title: entry.name,
                subtitle: entry.generic || null,
                gicon: entry.info.get_icon(),
                score: Math.min(s, 1.05),
                data: entry,
            });
        }
        results.sort((a, b) => b.score - a.score);
        return results.slice(0, 30);
    }

    activate(result, {reveal} = {}) {
        const app = this._appSystem.lookup_app(result.data.id);
        if (!app)
            return;
        if (reveal && app.can_open_new_window())
            app.open_new_window(-1);
        else
            app.activate();
    }

    copyText(result) {
        return result.data.info.get_filename?.() ?? result.title;
    }

    preview(result) {
        const {info} = result.data;
        return {
            gicon: info.get_icon(),
            title: result.title,
            text: info.get_description?.() || result.subtitle || null,
            footer: info.get_filename?.() ?? null,
        };
    }
}
