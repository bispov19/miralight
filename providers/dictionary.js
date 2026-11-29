// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Word definitions from a local WordNet database (English), if installed
// (Fedora: `sudo dnf install wordnet`). Lookups are binary searches in the
// sorted index files with small asynchronous reads: nothing is loaded into
// memory and nothing goes to the network.
//
// "define word" / "definir word" / "def word" promotes the definition to Top Hit.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Provider} from './provider.js';

const DIRS = ['/usr/share/wordnet-3.0/dict', '/usr/share/wordnet/dict', '/usr/share/WordNet/dict'];
const POS = [['noun', 'n'], ['verb', 'v'], ['adj', 'adj'], ['adv', 'adv']];
const PREFIX_RE = /^(define|definir|definição|definicao|def|dict)\s+/i;
const ICON = 'accessories-dictionary';

function readAt(path, offset, length, cancellable) {
    return new Promise((resolve, reject) => {
        Gio.File.new_for_path(path).read_async(GLib.PRIORITY_DEFAULT, cancellable, (f, res) => {
            let stream;
            try {
                stream = f.read_finish(res);
                stream.seek(offset, GLib.SeekType.SET, cancellable);
            } catch (e) {
                reject(e);
                return;
            }
            stream.read_bytes_async(length, GLib.PRIORITY_DEFAULT, cancellable, (s, r) => {
                try {
                    const bytes = s.read_bytes_finish(r);
                    resolve(new TextDecoder().decode(bytes.get_data() ?? new Uint8Array()));
                } catch (e) {
                    reject(e);
                } finally {
                    s.close_async(GLib.PRIORITY_LOW, null, null);
                }
            });
        });
    });
}

// Text of the first full line that starts after `pos` (or at 0).
async function lineAfter(path, pos, cancellable) {
    const chunk = await readAt(path, pos, 1024, cancellable);
    let start = 0;
    if (pos > 0) {
        const nl = chunk.indexOf('\n');
        if (nl < 0)
            return null;
        start = nl + 1;
    }
    const end = chunk.indexOf('\n', start);
    if (end < 0)
        return null;
    return chunk.slice(start, end);
}

async function lookup(indexPath, size, word, cancellable) {
    let lo = 0, hi = size;
    while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        // eslint-disable-next-line no-await-in-loop
        const line = await lineAfter(indexPath, mid, cancellable);
        const w = line?.split(' ')[0];
        if (w !== undefined && w < word)
            lo = mid;
        else
            hi = mid;
    }
    // Invariant: the line after `lo` sorts before `word`, the line after `hi`
    // does not; so the match, if any, is the line after `hi`.
    const line = await lineAfter(indexPath, hi, cancellable);
    if (!line || line.split(' ')[0] !== word)
        return null;
    const f = line.trim().split(' ');
    const synsetCount = Number(f[2]);
    return f.slice(f.length - synsetCount);
}

export class DictionaryProvider extends Provider {
    get id() {
        return 'dictionary';
    }

    get fast() {
        return false;
    }

    get categories() {
        return ['definition'];
    }

    get minLength() {
        return 3;
    }

    get available() {
        return this._dir !== null;
    }

    enable() {
        this._dir = null;
        this._sizes = new Map();
        for (const d of DIRS) {
            if (GLib.file_test(`${d}/index.noun`, GLib.FileTest.EXISTS)) {
                this._dir = d;
                break;
            }
        }
        if (!this._dir)
            console.log('Miralight: no local dictionary (WordNet) installed, definitions disabled');
    }

    _size(pos, cancellable) {
        if (this._sizes.has(pos))
            return Promise.resolve(this._sizes.get(pos));
        return new Promise((resolve, reject) => {
            Gio.File.new_for_path(`${this._dir}/index.${pos}`).query_info_async('standard::size',
                Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable, (f, res) => {
                    try {
                        const size = f.query_info_finish(res).get_size();
                        this._sizes.set(pos, size);
                        resolve(size);
                    } catch (e) {
                        reject(e);
                    }
                });
        });
    }

    destroy() {
        this._dir = null;
        this._sizes?.clear();
    }

    async query(query, cancellable) {
        let text = query.text.trim();
        const explicit = PREFIX_RE.test(text);
        if (explicit)
            text = text.replace(PREFIX_RE, '');
        const word = text.toLowerCase().replace(/\s+/g, '_');
        if (!/^[a-z][a-z'_.-]{2,40}$/.test(word))
            return [];

        const senses = [];
        await Promise.all(POS.map(async ([pos, abbr]) => {
            const size = await this._size(pos, cancellable);
            const offsets = await lookup(`${this._dir}/index.${pos}`, size, word, cancellable);
            if (!offsets)
                return;
            const lines = await Promise.all(offsets.slice(0, 4).map(o =>
                readAt(`${this._dir}/data.${pos}`, Number(o), 8192, cancellable)));
            for (const l of lines) {
                const gloss = l.split('\n')[0].split(' | ')[1];
                if (gloss)
                    senses.push({pos: abbr, order: POS.findIndex(p => p[0] === pos), gloss: gloss.trim()});
            }
        }));
        if (!senses.length)
            return [];
        senses.sort((a, b) => a.order - b.order);

        const display = word.replace(/_/g, ' ');
        return [{
            key: `dict:${word}`,
            category: 'definition',
            title: `${display} (${senses[0].pos})`,
            subtitle: senses[0].gloss,
            iconName: ICON,
            score: explicit ? 1.1 : 0.5,
            noTopHit: !explicit,
            noLearning: true,
            data: {word: display, senses},
        }];
    }

    activate(result) {
        const text = result.data.senses.map((s, i) => `${i + 1}. (${s.pos}) ${s.gloss}`).join('\n');
        this.ctx.ui.copyAndClose(`${result.data.word}\n${text}`);
        return false;
    }

    copyText(result) {
        return result.data.senses[0].gloss;
    }

    preview(result) {
        return {
            iconName: ICON,
            title: result.data.word,
            text: result.data.senses.slice(0, 8).map((s, i) => `${i + 1}. (${s.pos}) ${s.gloss}`).join('\n\n'),
            footer: _('WordNet (English)'),
        };
    }
}
