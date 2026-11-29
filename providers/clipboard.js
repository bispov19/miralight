// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Clipboard history (text only), kept in memory and never written to disk.
// Off by default; turned on in Preferences → Privacy.
//
//   "clip foo" / "cb foo"  -> search the history (empty: most recent first)
//   any 3+ letters          -> matching entries also show in their own section
//
// Text copied from password managers that mark it as secret
// (x-kde-passwordManagerHint) is never recorded.

import Meta from 'gi://Meta';
import St from 'gi://St';

import {gettext as _, ngettext} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Provider} from './provider.js';
import {normalize} from '../lib/text.js';

const PREFIX_RE = /^(clip|cb|clipboard|area)\s+|^(clip|cb)$/i;
const MAX_TEXT = 20000;
const ICON_NAME = 'edit-paste-symbolic';

export class ClipboardProvider extends Provider {
    get id() {
        return 'clipboard';
    }

    get categories() {
        return ['clipboard'];
    }

    get minLength() {
        return 2;
    }

    get available() {
        return this._watching;
    }

    enable() {
        this._history = [];   // newest first: {text, norm, time}
        this._watching = false;
        this._ownerId = 0;
        this._settingsIds = [
            this.ctx.settings.connect('changed::clipboard-history', () => this._sync()),
            this.ctx.settings.connect('changed::clipboard-history-size', () => this._trim()),
        ];
        this._sync();
    }

    destroy() {
        this._stop();
        for (const id of this._settingsIds ?? [])
            this.ctx.settings.disconnect(id);
        this._settingsIds = [];
    }

    _sync() {
        if (this.ctx.settings.get_boolean('clipboard-history'))
            this._start();
        else
            this._stop();
    }

    _start() {
        if (this._watching)
            return;
        this._watching = true;
        this._selection = global.display.get_selection();
        this._ownerId = this._selection.connect('owner-changed', (_sel, type, source) => {
            if (type !== Meta.SelectionType.SELECTION_CLIPBOARD || !source)
                return;
            const mimes = source.get_mimetypes?.() ?? [];
            if (mimes.includes('x-kde-passwordManagerHint'))
                return;
            if (!mimes.some(m => m.startsWith('text/') || m === 'UTF8_STRING' || m === 'STRING'))
                return;
            St.Clipboard.get_default().get_text(St.ClipboardType.CLIPBOARD, (_c, text) => {
                if (this._watching && text)
                    this._add(text);
            });
        });
    }

    _stop() {
        if (this._ownerId)
            this._selection?.disconnect(this._ownerId);
        this._ownerId = 0;
        this._selection = null;
        this._watching = false;
        this._history = [];
    }

    _add(text) {
        if (!text.trim() || text.length > MAX_TEXT)
            return;
        this._history = this._history.filter(h => h.text !== text);
        this._history.unshift({text, norm: normalize(text), time: Date.now()});
        this._trim();
    }

    _trim() {
        const max = this.ctx.settings.get_int('clipboard-history-size');
        if (this._history.length > max)
            this._history.length = max;
    }

    query(query) {
        if (!this._watching)
            return [];
        const raw = query.text;
        const m = PREFIX_RE.exec(raw);
        const explicit = !!m;
        const needle = normalize(explicit ? raw.slice(m[0].length) : raw).trim();
        if (!explicit && needle.length < 3)
            return [];

        const results = [];
        this._history.forEach((h, i) => {
            if (needle && !h.norm.includes(needle))
                return;
            const firstLine = h.text.trim().split('\n')[0];
            const title = firstLine.length > 120 ? `${firstLine.slice(0, 120)}…` : firstLine;
            const minutes = Math.round((Date.now() - h.time) / 60000);
            const ago = minutes < 1 ? _('just now')
                : minutes < 60 ? ngettext('%d minute ago', '%d minutes ago', minutes).format(minutes)
                    : ngettext('%d hour ago', '%d hours ago', Math.round(minutes / 60)).format(Math.round(minutes / 60));
            results.push({
                key: `clip:${i}:${h.time}`,
                category: 'clipboard',
                title,
                subtitle: `${ngettext('%d character', '%d characters', h.text.length).format(h.text.length)}  ·  ${ago}`,
                iconName: ICON_NAME,
                score: explicit ? 1.0 - i * 0.005 : 0.4 - i * 0.002,
                noTopHit: !explicit,
                noLearning: true,
                data: {text: h.text},
            });
        });
        return results.slice(0, 50);
    }

    activate(result) {
        this.ctx.ui.copyAndClose(result.data.text);
        return false;
    }

    copyText(result) {
        return result.data.text;
    }

    preview(result) {
        return {iconName: ICON_NAME, title: _('Clipboard'), text: result.data.text.slice(0, 4000), monospace: true};
    }
}
