// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Open windows: find a window by its title or app name and switch to it.

import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Provider} from './provider.js';
import {prepare, scoreFields} from '../lib/fuzzy.js';

export class WindowsProvider extends Provider {
    get id() {
        return 'windows';
    }

    get categories() {
        return ['windows'];
    }

    get minLength() {
        return 2;
    }

    query(query) {
        const tracker = Shell.WindowTracker.get_default();
        const results = [];
        for (const win of global.display.get_tab_list(Meta.TabList.NORMAL_ALL, null)) {
            if (win.is_skip_taskbar())
                continue;
            const title = win.get_title() ?? '';
            const app = tracker.get_window_app(win);
            const appName = app?.get_name() ?? '';
            const s = scoreFields(query.fuzzy, [[prepare(title), 0.8], [prepare(appName), 0.72]]);
            if (s <= 0)
                continue;
            const ws = win.get_workspace();
            const parts = [appName];
            if (ws && global.workspace_manager.n_workspaces > 1)
                parts.push(_('Workspace %d').format(ws.index() + 1));
            results.push({
                key: `win:${win.get_stable_sequence()}`,
                category: 'windows',
                title: title || appName,
                subtitle: parts.filter(Boolean).join('  ·  '),
                gicon: app?.get_icon() ?? null,
                iconName: 'focus-windows-symbolic',
                score: s,
                noLearning: true,
                data: {win, app},
            });
        }
        return results;
    }

    activate(result) {
        const {win} = result.data;
        // The window may have been closed while the box was open.
        if (win && !win.is_destroyed?.() && win.get_compositor_private())
            Main.activateWindow(win);
    }

    copyText(result) {
        return result.title;
    }

    preview(result) {
        return {gicon: result.gicon, iconName: result.iconName, title: result.title, text: result.subtitle};
    }
}
