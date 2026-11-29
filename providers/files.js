// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Files and folders from the system indexer (LocalSearch / Tracker 3),
// queried with SPARQL over D-Bus. Searches file names and, optionally,
// document contents (full-text index). No external commands are run.
//
// If the indexer is not running the provider simply stays unavailable.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {Provider} from './provider.js';
import {FILE_CATEGORIES} from '../search/query.js';
import {categoryForMime} from '../search/categories.js';
import {prepare, scoreFields} from '../lib/fuzzy.js';
import {normalize, tildify} from '../lib/text.js';
import {openUri, revealUri, uriToPath} from '../lib/fileOps.js';

// LocalSearch 3.8+ name first; the Tracker 3 name is kept as an alias.
const BUS_NAMES = ['org.freedesktop.LocalSearch3', 'org.freedesktop.Tracker3.Miner.Files'];
const LIMIT = 60;

const MIME_FILTERS = {
    folders: '?m2 = "inode/directory"',
    images: 'STRSTARTS(?m2, "image/")',
    pdf: '?m2 = "application/pdf"',
    music: 'STRSTARTS(?m2, "audio/")',
    videos: 'STRSTARTS(?m2, "video/")',
    documents: '(STRSTARTS(?m2, "text/") || STRSTARTS(?m2, "application/vnd.oasis.opendocument") || ' +
        'STRSTARTS(?m2, "application/vnd.openxmlformats-officedocument") || STRSTARTS(?m2, "application/vnd.ms-") || ' +
        '?m2 = "application/msword" || ?m2 = "application/rtf" || ?m2 = "application/epub+zip")',
};

function promise(fn) {
    return new Promise((resolve, reject) => {
        fn((source, res, finish) => {
            try {
                resolve(finish(res));
            } catch (e) {
                reject(e);
            }
        });
    });
}

export class FilesProvider extends Provider {
    get id() {
        return 'files';
    }

    get fast() {
        return false;
    }

    get minLength() {
        return 2;
    }

    get acceptsFiltersOnly() {
        return true;
    }

    get categories() {
        return FILE_CATEGORIES;
    }

    get available() {
        return this._connection !== null;
    }

    enable() {
        this._connection = null;
        this._Tsparql = null;
        this._statements = new Map();
        this._watchIds = [];
        this._cancellable = new Gio.Cancellable();
        this._home = GLib.get_home_dir();

        const {settings} = this.ctx;
        this._settingsIds = ['include-folders', 'exclude-folders', 'search-file-contents'].map(k =>
            settings.connect(`changed::${k}`, () => this._statements.clear()));

        this._init().catch(e => console.log(`Miralight: file search disabled (${e.message})`));
    }

    async _init() {
        // Load the SPARQL library lazily so a missing typelib only disables
        // this provider instead of breaking the extension.
        const {default: Tsparql} = await import('gi://Tsparql?version=3.0');
        this._Tsparql = Tsparql;

        for (const name of BUS_NAMES) {
            const id = Gio.bus_watch_name(Gio.BusType.SESSION, name, Gio.BusNameWatcherFlags.NONE,
                () => this._onAppeared(name),
                () => this._onVanished(name));
            this._watchIds.push(id);
        }
    }

    _onAppeared(name) {
        if (this._connection || this._connecting)
            return;
        this._connecting = true;
        const Tsparql = this._Tsparql;
        promise(cb => Tsparql.SparqlConnection.bus_new_async(name, null, null, this._cancellable,
            (o, res) => cb(o, res, r => Tsparql.SparqlConnection.bus_new_finish(r))))
            .then(conn => {
                this._connection = conn;
                this._busName = name;
                this._statements.clear();
            })
            .catch(e => {
                if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    console.log(`Miralight: could not connect to ${name}: ${e.message}`);
            })
            .finally(() => {
                this._connecting = false;
            });
    }

    _onVanished(name) {
        if (this._busName !== name)
            return;
        this._connection?.close?.();
        this._connection = null;
        this._busName = null;
        this._statements.clear();
    }

    destroy() {
        this._cancellable?.cancel();
        for (const id of this._watchIds ?? [])
            Gio.bus_unwatch_name(id);
        this._watchIds = [];
        for (const id of this._settingsIds ?? [])
            this.ctx.settings.disconnect(id);
        this._settingsIds = [];
        this._statements?.clear();
        this._connection?.close?.();
        this._connection = null;
        this._Tsparql = null;
    }

    _folderFilter() {
        const esc = s => this._Tsparql.sparql_escape_string(s);
        const toUri = p => {
            const path = p.startsWith('~') ? this._home + p.slice(1) : p;
            return Gio.File.new_for_path(path).get_uri().replace(/\/?$/, '/');
        };
        const parts = [];
        const include = this.ctx.settings.get_strv('include-folders').filter(Boolean);
        if (include.length)
            parts.push(`FILTER (${include.map(p => `STRSTARTS(?url, "${esc(toUri(p))}")`).join(' || ')})`);
        for (const p of this.ctx.settings.get_strv('exclude-folders').filter(Boolean))
            parts.push(`FILTER (!STRSTARTS(?url, "${esc(toUri(p))}"))`);
        return parts.join('\n');
    }

    _statement(mode, kinds, hasFolder) {
        const kindKey = kinds && !kinds.has('files')
            ? [...kinds].filter(k => MIME_FILTERS[k]).sort().join(',') : '';
        const key = `${mode}|${kindKey}|${hasFolder}`;
        let stmt = this._statements.get(key);
        if (stmt)
            return stmt;

        let match;
        if (mode === 'none') {
            match = `?file a nfo:FileDataObject .
                BIND (0 AS ?nm) BIND (0.0 AS ?r)`;
        } else {
            const byName = `{
                ?file a nfo:FileDataObject ; nfo:fileName ?name .
                BIND (tracker:unaccent(LCASE(?name)) AS ?lname)
                FILTER (CONTAINS(?lname, ~name))
                BIND (IF(STRSTARTS(?lname, ~name), 2, 1) AS ?nm)
                BIND (0.0 AS ?r)
            }`;
            const byContent = `{
                ?c fts:match ~fts ; nie:isStoredAs ?file .
                BIND (fts:rank(?c) AS ?r)
                BIND (0 AS ?nm)
            }`;
            match = mode === 'fts' ? `${byName} UNION ${byContent}` : byName;
        }

        const kindFilter = kindKey
            ? `?ie2 nie:isStoredAs ?file ; nie:mimeType ?m2 .
               FILTER (${kindKey.split(',').map(k => MIME_FILTERS[k]).join(' || ')})`
            : '';

        const sparql = `
            SELECT ?url (SAMPLE(?mime0) AS ?mime) (MAX(?mod0) AS ?mod) (MAX(?size0) AS ?size)
                   (MAX(?r) AS ?rank) (MAX(?nm) AS ?nameHit)
            WHERE {
                ${match}
                ?file nie:url ?url .
                ${kindFilter}
                ${hasFolder ? 'FILTER (STRSTARTS(?url, ~folder))' : ''}
                ${this._folderFilter()}
                OPTIONAL { ?file nfo:fileLastModified ?mod0 }
                OPTIONAL { ?file nfo:fileSize ?size0 }
                OPTIONAL { ?ie nie:isStoredAs ?file ; nie:mimeType ?mime0 }
            }
            GROUP BY ?url
            ORDER BY DESC(?nameHit) DESC(?rank) DESC(?mod)
            LIMIT ${LIMIT}`;

        stmt = this._connection.query_statement(sparql, null);
        this._statements.set(key, stmt);
        return stmt;
    }

    async query(query, cancellable) {
        if (!this._connection)
            return [];

        const name = normalize(query.text).trim();
        const ftsTerms = (query.text.match(/[\p{L}\p{N}]{2,}/gu) ?? []).map(t => `${t}*`);
        let mode = 'none';
        if (name)
            mode = this.ctx.settings.get_boolean('search-file-contents') && ftsTerms.length ? 'fts' : 'name';

        const {kinds, folder} = query.filters;
        const stmt = this._statement(mode, kinds, !!folder);
        stmt.clear_bindings();
        if (mode !== 'none')
            stmt.bind_string('name', name);
        if (mode === 'fts')
            stmt.bind_string('fts', ftsTerms.join(' '));
        if (folder)
            stmt.bind_string('folder', Gio.File.new_for_path(folder).get_uri().replace(/\/?$/, '/'));

        const cursor = await promise(cb => stmt.execute_async(cancellable,
            (o, res) => cb(o, res, r => stmt.execute_finish(r))));

        const rows = [];
        try {
            while (await promise(cb => cursor.next_async(cancellable,
                (o, res) => cb(o, res, r => cursor.next_finish(r))))) {
                rows.push({
                    url: cursor.get_string(0)[0],
                    mime: cursor.get_string(1)[0],
                    mod: cursor.get_string(2)[0],
                    size: cursor.get_string(3)[0],
                    rank: Number(cursor.get_string(4)[0] ?? 0),
                    nameHit: Number(cursor.get_string(5)[0] ?? 0),
                });
            }
        } finally {
            cursor.close();
        }

        return rows.map(row => this._toResult(row, query)).filter(Boolean);
    }

    _toResult(row, query) {
        if (!row.url)
            return null;
        const file = Gio.File.new_for_uri(row.url);
        const path = file.get_path();
        if (!path)
            return null;
        const basename = GLib.filename_display_basename(path);
        const parent = GLib.path_get_dirname(path);
        const mime = row.mime || 'application/octet-stream';
        const category = categoryForMime(mime);

        let score;
        if (!query.text) {
            score = 0.4;
        } else if (row.nameHit > 0) {
            const stem = basename.replace(/\.[^.]+$/, '');
            score = Math.max(0.45, scoreFields(query.fuzzy, [[prepare(stem), 0.88], [prepare(basename), 0.86]]));
        } else {
            score = 0.3 + 0.08 * Math.min(1, row.rank / 4);
        }

        const modified = parseDate(row.mod);
        if (modified && Date.now() - modified < 3 * 24 * 3600 * 1000)
            score += 0.03;

        return {
            key: `file:${row.url}`,
            category,
            title: basename,
            subtitle: tildify(parent, this._home),
            gicon: Gio.content_type_get_icon(mime),
            score,
            uri: row.url,
            mime,
            data: {path, size: Number(row.size ?? 0), modified, contentOnly: row.nameHit === 0},
        };
    }

    activate(result, {reveal} = {}) {
        if (reveal)
            revealUri(result.uri);
        else
            openUri(result.uri);
    }

    copyText(result) {
        return uriToPath(result.uri);
    }
}

function parseDate(v) {
    if (!v)
        return 0;
    if (/^\d+$/.test(v))
        return Number(v) * 1000;
    const t = Date.parse(v);
    return Number.isNaN(t) ? 0 : t;
}
