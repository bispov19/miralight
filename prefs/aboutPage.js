// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// About page: highlight card, links and credits. Only draws; the data comes
// from prefs.js. The card style (.about-hero) is in prefs.css.

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

function infoRow({icon, title, subtitle, wrap = false}) {
    const row = new Adw.ActionRow({title, subtitle, use_markup: false});
    if (wrap)
        row.subtitle_lines = 0;
    row.add_prefix(new Gtk.Image({icon_name: icon}));
    return row;
}

function linkRow(window, {icon, title, url}) {
    const row = infoRow({icon, title, subtitle: url.replace(/^https?:\/\//, '')});
    row.activatable = true;
    row.add_suffix(new Gtk.Image({icon_name: 'adw-external-link-symbolic'}));
    row.connect('activated', () => {
        new Gtk.UriLauncher({uri: url}).launch(window, null, (launcher, result) => {
            try {
                launcher.launch_finish(result);
            } catch (e) {
                console.warn(`Miralight: could not open ${url}: ${e.message}`);
            }
        });
    });
    return row;
}

function hero(info) {
    const box = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 10,
        css_classes: ['about-hero'],
    });
    box.append(new Gtk.Image({
        gicon: new Gio.FileIcon({file: Gio.File.new_for_path(info.logoPath)}),
        pixel_size: 140,
        margin_bottom: 4,
    }));
    box.append(new Gtk.Label({label: info.name, css_classes: ['title-1']}));
    box.append(new Gtk.Label({
        label: info.description,
        css_classes: ['dim-label'],
        wrap: true,
        justify: Gtk.Justification.CENTER,
        max_width_chars: 48,
    }));
    box.append(new Gtk.Label({
        label: `${_('Version %s').format(info.version)}  •  ${info.license}`,
        css_classes: ['dim-label', 'caption'],
    }));
    return box;
}

/**
 * @param {object} params
 * @param {Adw.PreferencesWindow} params.window
 * @param {object} params.info  see aboutInfo() in prefs.js
 * @returns {Adw.PreferencesPage}
 */
export function buildAboutPage({window, info}) {
    const page = new Adw.PreferencesPage({title: _('About'), icon_name: 'miralight-symbolic'});

    const top = new Adw.PreferencesGroup();
    top.add(hero(info));
    page.add(top);

    const links = new Adw.PreferencesGroup({title: _('Links')});
    links.add(linkRow(window, {
        icon: 'web-browser-symbolic',
        title: _('GitHub repository'),
        url: info.repoUrl,
    }));
    page.add(links);

    const credits = new Adw.PreferencesGroup({title: _('Credits')});
    credits.add(infoRow({
        icon: 'avatar-default-symbolic',
        title: info.author.name,
        subtitle: info.author.role,
    }));
    credits.add(infoRow({
        icon: 'starred-symbolic',
        title: _('Features'),
        subtitle: info.features.join(' · '),
        wrap: true,
    }));
    credits.add(infoRow({
        icon: 'dialog-information-symbolic',
        title: _('License'),
        subtitle: `${_('MIT with mandatory attribution')} (LicenseRef-MIT-Attribution)`,
        wrap: true,
    }));
    page.add(credits);

    return page;
}
