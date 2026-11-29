// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Minimal client for org.gnome.Shell.SearchProvider2, the interface GNOME
// apps (Settings, Contacts, Calendar...) use to answer the Overview search.
// Calls are asynchronous and cancellable; nothing is spawned by us — the
// service is D-Bus activated exactly as when searching in the Overview.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const IFACE = 'org.gnome.Shell.SearchProvider2';
const TIMEOUT_MS = 4000;

function call(busName, objectPath, method, params, replyType, cancellable) {
    return new Promise((resolve, reject) => {
        Gio.DBus.session.call(busName, objectPath, IFACE, method, params,
            replyType ? new GLib.VariantType(replyType) : null,
            Gio.DBusCallFlags.NONE, TIMEOUT_MS, cancellable ?? null,
            (conn, res) => {
                try {
                    resolve(conn.call_finish(res));
                } catch (e) {
                    reject(e);
                }
            });
    });
}

let activatable = null;

/**
 * Whether a bus name is running or can be D-Bus activated.
 *
 * @param {string} busName
 * @returns {Promise<boolean>}
 */
export async function busNameAvailable(busName) {
    if (!activatable) {
        activatable = new Promise(resolve => {
            Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
                'ListActivatableNames', null, new GLib.VariantType('(as)'), Gio.DBusCallFlags.NONE, -1, null,
                (conn, res) => {
                    try {
                        resolve(new Set(conn.call_finish(res).deepUnpack()[0]));
                    } catch {
                        resolve(new Set());
                    }
                });
        });
    }
    return (await activatable).has(busName);
}

/** Forget the cached list (called on disable). */
export function resetCache() {
    activatable = null;
}

export class RemoteSearch {
    /**
     * @param {string} busName
     * @param {string} objectPath
     */
    constructor(busName, objectPath) {
        this.busName = busName;
        this.objectPath = objectPath;
    }

    /**
     * @param {string[]} terms
     * @param {number} limit
     * @param {Gio.Cancellable} cancellable
     * @returns {Promise<Array<{id: string, name: string, description: string, gicon: Gio.Icon|null}>>}
     */
    async search(terms, limit, cancellable) {
        const [ids] = (await call(this.busName, this.objectPath, 'GetInitialResultSet',
            new GLib.Variant('(as)', [terms]), '(as)', cancellable)).deepUnpack();
        if (!ids.length)
            return [];
        const [metas] = (await call(this.busName, this.objectPath, 'GetResultMetas',
            new GLib.Variant('(as)', [ids.slice(0, limit)]), '(aa{sv})', cancellable)).deepUnpack();
        return metas.map(meta => {
            let gicon = null;
            try {
                if (meta.icon)
                    gicon = Gio.icon_deserialize(meta.icon);
                else if (meta.gicon)
                    gicon = Gio.icon_new_for_string(meta.gicon.unpack());
            } catch {
                gicon = null;
            }
            return {
                id: meta.id?.unpack() ?? '',
                name: meta.name?.unpack() ?? '',
                description: meta.description?.unpack() ?? '',
                gicon,
            };
        }).filter(m => m.id);
    }

    /**
     * @param {string} id
     * @param {string[]} terms
     */
    activate(id, terms) {
        call(this.busName, this.objectPath, 'ActivateResult',
            new GLib.Variant('(sasu)', [id, terms, global.get_current_time()]), null, null)
            .catch(e => console.warn(`Miralight: ${this.busName} could not open result: ${e.message}`));
    }
}
