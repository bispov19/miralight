// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Miralight — a universal search box for GNOME Shell.

import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {UsageStore} from './lib/usage.js';
import {SearchEngine} from './search/engine.js';
import {MiralightPanel} from './ui/panel.js';

import {AppsProvider} from './providers/apps.js';
import {FilesProvider} from './providers/files.js';
import {CalculatorProvider} from './providers/calculator.js';
import {ConverterProvider} from './providers/converter.js';
import {WebProvider} from './providers/web.js';
import {SettingsProvider, ContactsProvider, CalendarProvider} from './providers/remote.js';
import {WindowsProvider} from './providers/windows.js';
import {SystemProvider} from './providers/system.js';
import {EmojiProvider} from './providers/emoji.js';
import {ClipboardProvider} from './providers/clipboard.js';
import {DictionaryProvider} from './providers/dictionary.js';
import {resetCache as resetRemoteCache} from './lib/remoteSearch.js';

// Order matters only as a tie-breaker; categories define display order.
const PROVIDERS = [
    CalculatorProvider,
    ConverterProvider,
    AppsProvider,
    SettingsProvider,
    WindowsProvider,
    SystemProvider,
    FilesProvider,
    ContactsProvider,
    CalendarProvider,
    DictionaryProvider,
    EmojiProvider,
    ClipboardProvider,
    WebProvider,
];

export default class MiralightExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._usage = new UsageStore();
        this._usage.load();
        this._usageResetId = this._settings.connect('changed::usage-reset', () => this._usage.clear());

        // Shared context handed to every provider.
        const ctx = {
            settings: this._settings,
            usage: this._usage,
            extension: this,
            // Re-run the current search (e.g. when background data arrives).
            refresh: () => {
                if (this._panel?.isOpen)
                    this._engine?.refresh();
            },
            ui: {
                copyAndClose: text => this._panel?.copyAndClose(text),
            },
        };
        this._providers = [];
        for (const Klass of PROVIDERS) {
            try {
                const p = new Klass(ctx);
                p.enable();
                this._providers.push(p);
            } catch (e) {
                console.warn(`Miralight: provider ${Klass.name} could not start: ${e.message}`);
            }
        }

        this._engine = new SearchEngine({
            providers: this._providers,
            settings: this._settings,
            usage: this._usage,
            onUpdate: view => this._panel?.update(view),
        });
        this._panel = new MiralightPanel({settings: this._settings, engine: this._engine});

        Main.wm.addKeybinding('toggle-shortcut', this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this._panel.toggle());
    }

    disable() {
        Main.wm.removeKeybinding('toggle-shortcut');

        this._panel?.destroy();
        this._panel = null;

        this._engine?.destroy();
        this._engine = null;

        for (const p of this._providers ?? []) {
            try {
                p.destroy();
            } catch (e) {
                console.warn(`Miralight: provider ${p.id} cleanup failed: ${e.message}`);
            }
        }
        this._providers = null;

        if (this._usageResetId)
            this._settings.disconnect(this._usageResetId);
        this._usageResetId = 0;
        resetRemoteCache();
        this._usage?.destroy();
        this._usage = null;
        this._settings = null;
    }

    /** Handy for debugging from Looking Glass. */
    get panel() {
        return this._panel;
    }
}
