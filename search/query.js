// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Parses the text typed into a Query: strips filters such as
//   kind:pasta  kind:imagem  kind:pdf  em:~/Documentos  in:"~/My Folder"
// and prepares the remaining text for matching.

import GLib from 'gi://GLib';

import {normalize} from '../lib/text.js';
import {prepareQuery} from '../lib/fuzzy.js';

const FILE_CATEGORIES = ['documents', 'folders', 'images', 'pdf', 'music', 'videos', 'files'];

const KIND_ALIASES = new Map(Object.entries({
    // folders
    pasta: ['folders'], pastas: ['folders'], folder: ['folders'], folders: ['folders'], diretorio: ['folders'],
    // images
    imagem: ['images'], imagens: ['images'], image: ['images'], images: ['images'], foto: ['images'],
    fotos: ['images'], img: ['images'], picture: ['images'],
    // pdf
    pdf: ['pdf'],
    // documents
    documento: ['documents', 'pdf'], documentos: ['documents', 'pdf'], doc: ['documents', 'pdf'],
    docs: ['documents', 'pdf'], document: ['documents', 'pdf'], documents: ['documents', 'pdf'],
    texto: ['documents'], text: ['documents'],
    // audio / video
    musica: ['music'], musicas: ['music'], audio: ['music'], music: ['music'],
    video: ['videos'], videos: ['videos'], filme: ['videos'], filmes: ['videos'], movie: ['videos'],
    // any file
    arquivo: FILE_CATEGORIES, arquivos: FILE_CATEGORIES, file: FILE_CATEGORIES, files: FILE_CATEGORIES,
    // others
    app: ['apps'], apps: ['apps'], aplicativo: ['apps'], aplicativos: ['apps'], application: ['apps'],
    configuracao: ['settings'], configuracoes: ['settings'], settings: ['settings'], ajustes: ['settings'],
    contato: ['contacts'], contatos: ['contacts'], contact: ['contacts'], contacts: ['contacts'],
    evento: ['events'], eventos: ['events'], event: ['events'], events: ['events'],
    janela: ['windows'], janelas: ['windows'], window: ['windows'], windows: ['windows'],
    emoji: ['emoji'],
}));

const FILTER_RE = /(?:^|\s)(kind|tipo|em|in):(?:"([^"]*)"|(\S*))/giu;

export {FILE_CATEGORIES};

/**
 * @param {string} raw
 * @returns {import('../providers/provider.js').Query}
 */
export function parseQuery(raw) {
    const filters = {kinds: null, folder: null, unknownKind: false};
    const text = raw.replace(FILTER_RE, (_m, name, quoted, plain) => {
        const value = quoted ?? plain ?? '';
        if (!value)
            return ' ';
        const n = name.toLowerCase();
        if (n === 'kind' || n === 'tipo') {
            const cats = KIND_ALIASES.get(normalize(value));
            if (cats) {
                filters.kinds ??= new Set();
                cats.forEach(c => filters.kinds.add(c));
            } else {
                filters.unknownKind = true;
            }
        } else {
            filters.folder = expandFolder(value);
        }
        return ' ';
    }).trim();

    const fuzzy = prepareQuery(text);
    return {raw, text, norm: fuzzy.norm, fuzzy, filters};
}

function expandFolder(value) {
    let path = value;
    if (path === '~' || path.startsWith('~/'))
        path = GLib.get_home_dir() + path.slice(1);
    else if (!path.startsWith('/'))
        path = GLib.build_filenamev([GLib.get_home_dir(), path]);
    return path.replace(/\/+$/, '') || '/';
}

/**
 * Whether results of `category` may be shown for this query.
 *
 * @param {import('../providers/provider.js').Query} query
 * @param {string} category
 * @returns {boolean}
 */
export function categoryAllowed(query, category) {
    const {kinds, folder} = query.filters;
    if (kinds && !kinds.has(category))
        return false;
    if (folder && !FILE_CATEGORIES.includes(category))
        return false;
    return true;
}

/**
 * True when the query has filters that only make sense for files.
 *
 * @param {import('../providers/provider.js').Query} query
 * @returns {boolean}
 */
export function hasFilters(query) {
    return !!(query.filters.kinds || query.filters.folder);
}
