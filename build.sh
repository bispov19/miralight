#!/bin/bash
# Miralight
# Copyright (c) 2026 Vinícius de Souza Bispo
# Licensed under the MIT License with Attribution Requirement - see LICENSE file
# SPDX-License-Identifier: LicenseRef-MIT-Attribution
#
# Usage: ./build.sh [all|pot|pack|install|nested]
set -euo pipefail
cd "$(dirname "$0")"
UUID=miralight@viniciusbispo19

compile() {
    glib-compile-schemas --strict schemas/
    for po in po/*.po; do
        lang=$(basename "$po" .po)
        mkdir -p "locale/$lang/LC_MESSAGES"
        msgfmt --check -o "locale/$lang/LC_MESSAGES/miralight.mo" "$po"
    done
}

case "${1:-all}" in
all) compile ;;
pot) xgettext --from-code=UTF-8 --language=JavaScript -k_ -kngettext:1,2 -o po/miralight.pot $(find . -name '*.js' -not -path './build/*' | sort) ;;
pack)
    compile
    mkdir -p build
    gnome-extensions pack --force --out-dir=build \
        --extra-source=lib --extra-source=search --extra-source=providers --extra-source=ui \
        --extra-source=prefs --extra-source=prefs.css --extra-source=icons \
        --extra-source=LICENSE --podir=po \
        --schema=schemas/org.gnome.shell.extensions.miralight.gschema.xml .
    echo "build/$UUID.shell-extension.zip"
    ;;
install)
    target="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"
    if [ -L "$target" ]; then
        # Development setup: the extension folder is a symlink to this source tree.
        # "gnome-extensions install --force" would delete it, so refuse.
        echo "$target is a symlink to the source tree; nothing to install."; exit 0
    fi
    "$0" pack && gnome-extensions install --force "build/$UUID.shell-extension.zip" ;;
nested) MUTTER_DEBUG_DUMMY_MODE_SPECS=1600x1000 dbus-run-session -- gnome-shell --devkit --wayland ;;
*) echo "usage: $0 [all|pot|pack|install|nested]"; exit 1 ;;
esac
