// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Result categories, in display order. Providers tag each result with one
// of these ids; the engine groups and orders sections with this table.

/** @type {Array<{id: string, title: string}>} titles are translated by the UI */
export const CATEGORIES = [
    {id: 'calculator', title: 'Calculator'},
    {id: 'conversion', title: 'Conversion'},
    {id: 'apps', title: 'Applications'},
    {id: 'settings', title: 'Settings'},
    {id: 'windows', title: 'Open Windows'},
    {id: 'system', title: 'System Actions'},
    {id: 'documents', title: 'Documents'},
    {id: 'folders', title: 'Folders'},
    {id: 'images', title: 'Images'},
    {id: 'pdf', title: 'PDF Documents'},
    {id: 'music', title: 'Music'},
    {id: 'videos', title: 'Movies'},
    {id: 'files', title: 'Other Files'},
    {id: 'contacts', title: 'Contacts'},
    {id: 'events', title: 'Events'},
    {id: 'definition', title: 'Definition'},
    {id: 'emoji', title: 'Emoji'},
    {id: 'clipboard', title: 'Clipboard'},
    {id: 'web', title: 'Web'},
];

export const CATEGORY_ORDER = new Map(CATEGORIES.map((c, i) => [c.id, i]));

/**
 * Map a MIME type to a file category id.
 *
 * @param {string} mime
 * @returns {string}
 */
export function categoryForMime(mime) {
    if (!mime)
        return 'files';
    if (mime === 'inode/directory')
        return 'folders';
    if (mime === 'application/pdf')
        return 'pdf';
    if (mime.startsWith('image/'))
        return 'images';
    if (mime.startsWith('audio/'))
        return 'music';
    if (mime.startsWith('video/'))
        return 'videos';
    if (mime.startsWith('text/') ||
        mime.startsWith('application/vnd.oasis.opendocument') ||
        mime.startsWith('application/vnd.openxmlformats-officedocument') ||
        mime.startsWith('application/vnd.ms-') ||
        mime === 'application/msword' ||
        mime === 'application/rtf' ||
        mime === 'application/epub+zip' ||
        mime === 'application/x-iwork-keynote-sffkey' ||
        mime === 'application/json' ||
        mime === 'application/xml')
        return 'documents';
    return 'files';
}
