// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Translatable UI strings that are looked up by id.

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

let categoryTitles = null;

/**
 * @param {string} id  category id from search/categories.js
 * @returns {string}
 */
export function categoryTitle(id) {
    categoryTitles ??= new Map([
        ['tophit', _('Top Hit')],
        ['calculator', _('Calculator')],
        ['conversion', _('Conversion')],
        ['apps', _('Applications')],
        ['settings', _('Settings')],
        ['windows', _('Open Windows')],
        ['system', _('System Actions')],
        ['documents', _('Documents')],
        ['folders', _('Folders')],
        ['images', _('Images')],
        ['pdf', _('PDF Documents')],
        ['music', _('Music')],
        ['videos', _('Movies')],
        ['files', _('Other Files')],
        ['contacts', _('Contacts')],
        ['events', _('Events')],
        ['definition', _('Definition')],
        ['emoji', _('Emoji')],
        ['clipboard', _('Clipboard')],
        ['web', _('Web')],
    ]);
    return categoryTitles.get(id) ?? id;
}
