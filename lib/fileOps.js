// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Opening, revealing and copying files. Everything goes through Gio or
// D-Bus; no external commands are executed.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

/**
 * Open a URI with its default application.
 *
 * @param {string} uri
 */
export function openUri(uri) {
    const ctx = global.create_app_launch_context(0, -1);
    Gio.AppInfo.launch_default_for_uri_async(uri, ctx, null, (_o, res) => {
        try {
            Gio.AppInfo.launch_default_for_uri_finish(res);
        } catch (e) {
            console.warn(`Miralight: could not open ${uri}: ${e.message}`);
        }
    });
}

/**
 * Show the file selected in the file manager (org.freedesktop.FileManager1).
 *
 * @param {string} uri
 */
export function revealUri(uri) {
    Gio.DBus.session.call(
        'org.freedesktop.FileManager1',
        '/org/freedesktop/FileManager1',
        'org.freedesktop.FileManager1',
        'ShowItems',
        new GLib.Variant('(ass)', [[uri], '']),
        null, Gio.DBusCallFlags.NONE, -1, null,
        (conn, res) => {
            try {
                conn.call_finish(res);
            } catch (e) {
                console.warn(`Miralight: could not show ${uri} in the file manager: ${e.message}`);
                // Fall back to opening the parent folder.
                const parent = Gio.File.new_for_uri(uri).get_parent();
                if (parent)
                    openUri(parent.get_uri());
            }
        });
}

/**
 * Local path for display / copying (falls back to the URI).
 *
 * @param {string} uri
 * @returns {string}
 */
export function uriToPath(uri) {
    try {
        return Gio.File.new_for_uri(uri).get_path() ?? uri;
    } catch {
        return uri;
    }
}
