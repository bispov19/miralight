// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Web search. Nothing is sent anywhere until the user opens one of these
// results; then the default browser opens the engine's URL.
//
//  - "g gnome shell"  -> search Google directly (prefixes from the preferences)
//  - anything else    -> last item: "Search the web for …" with the default engine
//  - "gnome.org"      -> "Open gnome.org"

import Gio from 'gi://Gio';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Provider} from './provider.js';
import {openUri} from '../lib/fileOps.js';
import {hasFilters} from '../search/query.js';

const ICON = Gio.ThemedIcon.new_from_names(['web-browser', 'applications-internet', 'web-browser-symbolic']);
const URL_RE = /^(https?:\/\/)?([\p{L}\p{N}-]+\.)+[\p{L}]{2,}(:\d+)?(\/\S*)?$/u;

export class WebProvider extends Provider {
    get id() {
        return 'web';
    }

    get categories() {
        return ['web'];
    }

    get minLength() {
        return 2;
    }

    enable() {
        this._load();
        this._changedIds = ['web-engines', 'default-web-engine'].map(k =>
            this.ctx.settings.connect(`changed::${k}`, () => this._load()));
    }

    destroy() {
        for (const id of this._changedIds ?? [])
            this.ctx.settings.disconnect(id);
        this._changedIds = [];
    }

    _load() {
        const s = this.ctx.settings;
        this._engines = s.get_value('web-engines').deepUnpack()
            .filter(([prefix, name, url]) => prefix && name && url.includes('%s'))
            .map(([prefix, name, url]) => ({prefix: prefix.toLowerCase(), name, url}));
        const def = s.get_string('default-web-engine');
        this._default = this._engines.find(e => e.prefix === def) ?? this._engines[0] ?? null;
    }

    query(query) {
        if (hasFilters(query) || query.text.startsWith(':'))
            return [];
        const text = query.text.trim();
        const results = [];

        // "g something" -> that engine, as Top Hit.
        const m = /^(\S+)\s+(.+)$/.exec(text);
        const engine = m ? this._engines.find(e => e.prefix === m[1].toLowerCase()) : null;
        if (engine) {
            results.push(this._item(engine, m[2], 1.2, false));
            return results;
        }

        if (URL_RE.test(text) && !/\s/.test(text)) {
            const url = /^https?:\/\//.test(text) ? text : `https://${text}`;
            results.push({
                key: 'web:open-url',
                category: 'web',
                title: _('Open %s').format(text),
                subtitle: url,
                gicon: ICON,
                score: 0.9,
                noLearning: true,
                data: {url},
            });
        }

        if (this._default)
            results.push(this._item(this._default, text, 0.02, true));
        return results;
    }

    _item(engine, text, score, noTopHit) {
        return {
            key: `web:${engine.prefix}`,
            category: 'web',
            // Translators: "Search the web for “cats”" — first %s is the text, second the engine.
            title: _('Search %s for “%s”').format(engine.name, text),
            subtitle: engine.url.replace('%s', '…'),
            gicon: ICON,
            score,
            noTopHit,
            noLearning: true,
            data: {url: engine.url.replace('%s', encodeURIComponent(text))},
        };
    }

    activate(result) {
        openUri(result.data.url);
    }

    copyText(result) {
        return result.data.url;
    }

    preview(result) {
        return {gicon: result.gicon, title: result.title, text: result.data.url};
    }
}
