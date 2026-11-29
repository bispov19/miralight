// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// System actions: lock, suspend, restart, power off, log out, switch user...
// Uses the Shell's own action list (the same one the Overview search uses),
// so names and keywords are already translated. Power off, restart and log
// out go through the session's confirmation dialog.

import GLib from 'gi://GLib';

import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';

import {Provider} from './provider.js';
import {prepare, scoreFields} from '../lib/fuzzy.js';

const ACTION_DELAY_MS = 180;

// [action id, SystemActions availability getter]
const KNOWN_ACTIONS = [
    ['lock-screen', 'canLockScreen'],
    ['suspend', 'canSuspend'],
    ['power-off', 'canPowerOff'],
    ['restart', 'canRestart'],
    ['logout', 'canLogout'],
    ['switch-user', 'canSwitchUser'],
];

export class SystemProvider extends Provider {
    get id() {
        return 'system';
    }

    get categories() {
        return ['system'];
    }

    get minLength() {
        return 3;
    }

    enable() {
        this._timeoutId = 0;
    }

    destroy() {
        if (this._timeoutId)
            GLib.source_remove(this._timeoutId);
        this._timeoutId = 0;
    }

    query(query) {
        const actions = SystemActions.getDefault();
        // The Shell matches translated keywords; also match the action names
        // themselves, so "bloquear" finds "Bloquear tela".
        let keywordHits;
        try {
            keywordHits = new Set(actions.getMatchingActions(query.fuzzy.tokens));
        } catch {
            keywordHits = new Set();
        }
        const results = [];
        for (const [id, can] of KNOWN_ACTIONS) {
            let available;
            try {
                available = actions[can];
            } catch {
                available = false;
            }
            if (!available)
                continue;
            const name = actions.getName(id);
            let score = scoreFields(query.fuzzy, [[prepare(name), 0.92]]);
            if (keywordHits.has(id))
                score = Math.max(score, 0.7);
            if (score < 0.45)
                continue;
            results.push({
                key: `system:${id}`,
                category: 'system',
                title: name,
                iconName: actions.getIconName(id),
                score,
                data: {id},
            });
        }
        return results;
    }

    activate(result) {
        // Run after the search box has closed, so dialogs (confirmation, lock
        // screen) do not appear underneath it.
        if (this._timeoutId)
            GLib.source_remove(this._timeoutId);
        this._timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ACTION_DELAY_MS, () => {
            this._timeoutId = 0;
            try {
                SystemActions.getDefault().activateAction(result.data.id);
            } catch (e) {
                console.warn(`Miralight: system action failed: ${e.message}`);
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    copyText() {
        return null;
    }

    preview(result) {
        return {iconName: result.iconName, title: result.title};
    }
}
