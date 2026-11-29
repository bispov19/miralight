// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Results from GNOME apps that publish an Overview search provider:
//   Settings panels, Contacts and Calendar events.
// Contacts and events come from Evolution Data Server through those apps.
// If an app is not installed, its provider stays unavailable.

import GioUnix from 'gi://GioUnix';

import {Provider} from './provider.js';
import {RemoteSearch, busNameAvailable} from '../lib/remoteSearch.js';
import {prepare, scoreFields} from '../lib/fuzzy.js';

class RemoteProvider extends Provider {
    /** @returns {{busName: string, objectPath: string, desktopId: string, category: string}} */
    get spec() {
        throw new Error('not implemented');
    }

    get fast() {
        return false;
    }

    get minLength() {
        return 3;
    }

    get categories() {
        return [this.spec.category];
    }

    get available() {
        return this._available === true;
    }

    get limit() {
        return 8;
    }

    enable() {
        const {busName, objectPath, desktopId} = this.spec;
        this._remote = new RemoteSearch(busName, objectPath);
        this._available = false;
        this._app = GioUnix.DesktopAppInfo.new(desktopId);
        if (!this._app)
            return;
        busNameAvailable(busName).then(ok => {
            if (this._remote)
                this._available = ok;
            if (!ok)
                console.log(`Miralight: ${busName} not available, ${this.id} results disabled`);
        });
    }

    destroy() {
        this._remote = null;
        this._available = false;
        this._app = null;
    }

    async query(query, cancellable) {
        const terms = query.fuzzy.tokens;
        if (!terms.length || !this._remote)
            return [];
        const metas = await this._remote.search(terms, this.limit, cancellable);
        const {category} = this.spec;
        return metas.map((m, i) => ({
            key: `${this.id}:${m.id}`,
            category,
            title: m.name,
            subtitle: m.description.split('\n')[0] || null,
            gicon: m.gicon ?? this._app?.get_icon() ?? null,
            score: this.rank(query, m, i),
            data: {id: m.id, terms, description: m.description},
        }));
    }

    rank(query, meta, index) {
        return Math.max(0.3, scoreFields(query.fuzzy, [[prepare(meta.name), 0.9]])) - index * 0.01;
    }

    activate(result) {
        this._remote?.activate(result.data.id, result.data.terms);
    }

    preview(result) {
        return {
            gicon: result.gicon,
            title: result.title,
            text: result.data.description || null,
        };
    }
}

export class SettingsProvider extends RemoteProvider {
    get id() {
        return 'settings';
    }

    get minLength() {
        return 2;
    }

    get spec() {
        return {
            busName: 'org.gnome.Settings.SearchProvider',
            objectPath: '/org/gnome/Settings/SearchProvider',
            desktopId: 'org.gnome.Settings.desktop',
            category: 'settings',
        };
    }

    rank(query, meta, index) {
        // Panels matched through keywords ("som" -> Sound) still rank well.
        return Math.max(0.55 - index * 0.04, scoreFields(query.fuzzy, [[prepare(meta.name), 0.97]]));
    }
}

export class ContactsProvider extends RemoteProvider {
    get id() {
        return 'contacts';
    }

    get spec() {
        return {
            busName: 'org.gnome.Contacts.SearchProvider',
            objectPath: '/org/gnome/Contacts/SearchProvider',
            desktopId: 'org.gnome.Contacts.desktop',
            category: 'contacts',
        };
    }
}

export class CalendarProvider extends RemoteProvider {
    get id() {
        return 'calendar';
    }

    get spec() {
        return {
            busName: 'org.gnome.Calendar',
            objectPath: '/org/gnome/Calendar/SearchProvider',
            desktopId: 'org.gnome.Calendar.desktop',
            category: 'events',
        };
    }

    rank(query, meta, index) {
        return Math.max(0.35, scoreFields(query.fuzzy, [[prepare(meta.name), 0.8]])) - index * 0.01;
    }
}
