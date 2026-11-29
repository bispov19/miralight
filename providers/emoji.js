// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Emoji search by name, using the Unicode CLDR annotations installed with the
// system (in the user's language, falling back to English). Enter copies.
//
// Type ":" to search only emoji (e.g. ":coração").
// The annotation files are read lazily the first time, in small idle slices.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {Provider} from './provider.js';
import {normalize} from '../lib/text.js';

Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');

const CLDR_DIRS = ['/usr/share/unicode/cldr/common/annotations', '/usr/share/unicode/cldr/common/annotationsDerived'];
const EMOJI_RE = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
const SKIN_TONE_RE = /[\u{1F3FB}-\u{1F3FF}]/u;
const LINE_RE = /<annotation cp="([^"]+)"( type="tts")?>([^<]*)<\/annotation>/;
const SLICE = 1500;

function unescapeXml(s) {
    return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

export class EmojiProvider extends Provider {
    get id() {
        return 'emoji';
    }

    get categories() {
        return ['emoji'];
    }

    get minLength() {
        return 2;
    }

    enable() {
        this._index = null;       // [{emoji, name, words: string[]}]
        this._loading = null;
        this._idleId = 0;
        this._cancellable = new Gio.Cancellable();
    }

    destroy() {
        this._cancellable.cancel();
        if (this._idleId)
            GLib.source_remove(this._idleId);
        this._idleId = 0;
        this._index = null;
    }

    _languages() {
        const langs = [];
        for (const l of GLib.get_language_names()) {
            const base = l.split(/[.@]/)[0];
            if (base && base !== 'C' && !langs.includes(base))
                langs.push(base);
        }
        langs.push('en');
        return langs;
    }

    _load() {
        this._loading ??= this._loadAll().then(index => {
            this._index = index;
            this.ctx.refresh();
        }).catch(e => {
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                console.log(`Miralight: emoji names not available: ${e.message}`);
            this._index = [];
        });
    }

    async _loadAll() {
        // First language with an annotation file wins (pt_BR -> pt -> en).
        let lang = null;
        for (const l of this._languages()) {
            for (const cand of [l, l.split('_')[0]]) {
                if (GLib.file_test(`${CLDR_DIRS[0]}/${cand}.xml`, GLib.FileTest.EXISTS)) {
                    lang = cand;
                    break;
                }
            }
            if (lang)
                break;
        }
        if (!lang)
            throw new Error('CLDR annotations not installed');

        const byEmoji = new Map();
        for (const dir of CLDR_DIRS) {
            const file = Gio.File.new_for_path(`${dir}/${lang}.xml`);
            let bytes;
            try {
                [bytes] = await file.load_contents_async(this._cancellable);
            } catch (e) {
                if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    throw e;
                continue;
            }
            const lines = new TextDecoder().decode(bytes).split('\n');
            await this._parseInSlices(lines, byEmoji);
        }
        return [...byEmoji.values()].filter(e => e.name);
    }

    _parseInSlices(lines, byEmoji) {
        return new Promise((resolve, reject) => {
            let i = 0;
            const step = () => {
                if (this._cancellable.is_cancelled()) {
                    this._idleId = 0;
                    reject(new GLib.Error(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED, 'cancelled'));
                    return GLib.SOURCE_REMOVE;
                }
                const end = Math.min(lines.length, i + SLICE);
                for (; i < end; i++) {
                    const m = LINE_RE.exec(lines[i]);
                    if (!m)
                        continue;
                    const emoji = m[1];
                    if (!EMOJI_RE.test(emoji) || SKIN_TONE_RE.test(emoji))
                        continue;
                    let e = byEmoji.get(emoji);
                    if (!e) {
                        e = {emoji, name: '', words: []};
                        byEmoji.set(emoji, e);
                    }
                    const text = unescapeXml(m[3]);
                    if (m[2]) {
                        e.name = text;
                        e.words.unshift(normalize(text));
                    } else {
                        e.words.push(...text.split('|').map(w => normalize(w.trim())).filter(Boolean));
                    }
                }
                if (i >= lines.length) {
                    this._idleId = 0;
                    resolve();
                    return GLib.SOURCE_REMOVE;
                }
                return GLib.SOURCE_CONTINUE;
            };
            this._idleId = GLib.idle_add(GLib.PRIORITY_LOW, step);
        });
    }

    query(query) {
        let text = query.norm;
        const explicit = text.startsWith(':');
        if (explicit)
            text = text.slice(1).trim();
        if (!explicit && text.length < 3)
            return [];
        if (!text)
            return [];
        if (!this._index) {
            this._load();
            return [];
        }

        const results = [];
        for (const e of this._index) {
            let s = 0;
            if (e.words[0] === text)
                s = 0.95;
            else if (e.words[0]?.startsWith(text))
                s = 0.85;
            else if (e.words.some(w => w === text))
                s = 0.8;
            else if (e.words.some(w => w.startsWith(text)))
                s = 0.7;
            else if (text.length >= 4 && e.words[0]?.includes(text))
                s = 0.55;
            if (s > 0) {
                results.push({
                    key: `emoji:${e.emoji}`,
                    category: 'emoji',
                    title: e.name,
                    glyph: e.emoji,
                    score: explicit ? s + 0.2 : s * 0.6,
                    noTopHit: !explicit,
                    data: {emoji: e.emoji},
                });
            }
        }
        results.sort((a, b) => b.score - a.score);
        return results.slice(0, 40);
    }

    activate(result) {
        this.ctx.ui.copyAndClose(result.data.emoji);
        return false;
    }

    copyText(result) {
        return result.data.emoji;
    }

    preview(result) {
        return {glyph: result.data.emoji, title: result.title};
    }
}
