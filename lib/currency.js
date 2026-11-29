// Miralight
// Copyright (c) 2026 Vinícius de Souza Bispo
// Licensed under the MIT License with Attribution Requirement - see LICENSE file
// SPDX-License-Identifier: LicenseRef-MIT-Attribution
//
// Currency exchange rates.
//
// Rates come from the Frankfurter API (European Central Bank reference rates,
// free, no key). They are cached in ~/.cache/miralight/rates.json and only
// refreshed in the background when a currency conversion is actually typed
// and the cache is older than REFRESH_AFTER. The request contains nothing
// typed by the user: it always asks for the full EUR table.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');
Gio._promisify(Gio.File.prototype, 'replace_contents_bytes_async', 'replace_contents_finish');

const URL = 'https://api.frankfurter.dev/v1/latest?base=EUR';
const REFRESH_AFTER_MS = 12 * 3600 * 1000;
const RETRY_AFTER_MS = 15 * 60 * 1000;

/** Currencies published by the ECB / Frankfurter. */
export const CURRENCIES = new Set(('AUD BGN BRL CAD CHF CNY CZK DKK EUR GBP HKD HUF IDR ILS INR ISK JPY KRW ' +
    'MXN MYR NOK NZD PHP PLN RON SEK SGD THB TRY USD ZAR').split(' '));

const ALIASES = new Map(Object.entries({
    'dolar': 'USD', 'dolares': 'USD', 'dollar': 'USD', 'dollars': 'USD', 'us$': 'USD', '$': 'USD',
    'dolar americano': 'USD', 'dolares americanos': 'USD', 'us dollar': 'USD',
    'real': 'BRL', 'reais': 'BRL', 'r$': 'BRL',
    'euro': 'EUR', 'euros': 'EUR', '€': 'EUR',
    'libra esterlina': 'GBP', 'libras esterlinas': 'GBP', 'pound sterling': 'GBP', '£': 'GBP',
    'iene': 'JPY', 'ienes': 'JPY', 'yen': 'JPY', '¥': 'JPY',
    'yuan': 'CNY', 'renminbi': 'CNY',
    'dolar canadense': 'CAD', 'dolares canadenses': 'CAD', 'canadian dollar': 'CAD',
    'dolar australiano': 'AUD', 'dolares australianos': 'AUD', 'australian dollar': 'AUD',
    'franco suico': 'CHF', 'francos suicos': 'CHF', 'swiss franc': 'CHF',
    'peso mexicano': 'MXN', 'pesos mexicanos': 'MXN', 'mexican peso': 'MXN',
    'rupia': 'INR', 'rupias': 'INR', 'rupee': 'INR', 'rupees': 'INR', '₹': 'INR',
    'won': 'KRW', '₩': 'KRW',
    'lira turca': 'TRY', 'liras turcas': 'TRY', 'turkish lira': 'TRY',
    'rand': 'ZAR', 'zloty': 'PLN', 'coroa sueca': 'SEK', 'coroas suecas': 'SEK',
    'coroa norueguesa': 'NOK', 'coroa dinamarquesa': 'DKK',
}));

const REGION_CURRENCY = {
    BR: 'BRL', US: 'USD', PT: 'EUR', ES: 'EUR', FR: 'EUR', DE: 'EUR', IT: 'EUR', NL: 'EUR', IE: 'EUR',
    GB: 'GBP', JP: 'JPY', CA: 'CAD', AU: 'AUD', MX: 'MXN', IN: 'INR', CH: 'CHF', CN: 'CNY',
};

/**
 * @param {string} normalizedText  lowercase, no accents
 * @param {string} rawText
 * @returns {string|null} ISO code
 */
export function findCurrency(normalizedText, rawText) {
    const up = rawText.trim().toUpperCase();
    if (CURRENCIES.has(up))
        return up;
    return ALIASES.get(normalizedText.trim()) ?? null;
}

/** @returns {string} currency of the user's region (default USD) */
export function localCurrency() {
    try {
        const loc = new Intl.NumberFormat().resolvedOptions().locale;
        const region = loc.split('-').find(p => /^[A-Z]{2}$/.test(p));
        return REGION_CURRENCY[region] ?? 'USD';
    } catch {
        return 'USD';
    }
}

export class CurrencyRates {
    /**
     * @param {object} params
     * @param {Gio.Settings} params.settings
     * @param {() => void} params.onUpdated
     */
    constructor({settings, onUpdated}) {
        this._settings = settings;
        this._onUpdated = onUpdated;
        this._rates = null;       // {EUR: 1, USD: 1.1, ...}
        this._date = null;        // ECB date "YYYY-MM-DD"
        this._fetchedAt = 0;      // ms
        this._lastAttempt = 0;
        this._fetching = false;
        this._session = null;
        this._cancellable = new Gio.Cancellable();
        this._file = Gio.File.new_for_path(
            GLib.build_filenamev([GLib.get_user_cache_dir(), 'miralight', 'rates.json']));
        this._loaded = this._load();
    }

    get hasRates() {
        return this._rates !== null;
    }

    get date() {
        return this._date;
    }

    get fetching() {
        return this._fetching;
    }

    get onlineEnabled() {
        return this._settings.get_boolean('currency-online-rates');
    }

    /**
     * @param {string} from
     * @param {string} to
     * @returns {number|null}
     */
    rate(from, to) {
        const r = this._rates;
        if (!r || !(from in r) || !(to in r))
            return null;
        return r[to] / r[from];
    }

    /** Refresh in the background if the cache is old. Never blocks. */
    ensureFresh() {
        if (!this.onlineEnabled || this._fetching)
            return;
        const now = Date.now();
        if (this._rates && now - this._fetchedAt < REFRESH_AFTER_MS)
            return;
        if (now - this._lastAttempt < RETRY_AFTER_MS)
            return;
        this._lastAttempt = now;
        this._fetching = true;
        this._loaded
            .then(() => {
                if (this._rates && Date.now() - this._fetchedAt < REFRESH_AFTER_MS)
                    return false;
                return this._fetch().then(() => true);
            })
            .then(changed => {
                if (changed)
                    this._onUpdated?.();
            })
            .catch(e => {
                if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    console.log(`Miralight: could not update currency rates: ${e.message}`);
            })
            .finally(() => {
                this._fetching = false;
            });
    }

    async _load() {
        try {
            const [bytes] = await this._file.load_contents_async(this._cancellable);
            this._apply(JSON.parse(new TextDecoder().decode(bytes)));
        } catch (e) {
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND) &&
                !e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                console.debug(`Miralight: ignoring currency cache: ${e.message}`);
        }
    }

    _apply(data) {
        const rates = data?.rates;
        if (!rates || typeof rates !== 'object')
            throw new Error('invalid rates');
        const clean = {EUR: 1};
        for (const [code, v] of Object.entries(rates)) {
            if (/^[A-Z]{3}$/.test(code) && typeof v === 'number' && v > 0 && Number.isFinite(v))
                clean[code] = v;
        }
        if (Object.keys(clean).length < 5)
            throw new Error('too few rates');
        this._rates = clean;
        this._date = typeof data.date === 'string' ? data.date : null;
        this._fetchedAt = typeof data.fetchedAt === 'number' ? data.fetchedAt : Date.now();
    }

    async _fetch() {
        const {default: Soup} = await import('gi://Soup?version=3.0');
        this._session ??= new Soup.Session({timeout: 15, user_agent: 'Miralight-GNOME-Extension'});
        const msg = Soup.Message.new('GET', URL);
        const bytes = await new Promise((resolve, reject) => {
            this._session.send_and_read_async(msg, GLib.PRIORITY_LOW, this._cancellable, (s, res) => {
                try {
                    resolve(s.send_and_read_finish(res));
                } catch (e) {
                    reject(e);
                }
            });
        });
        if (msg.get_status() !== Soup.Status.OK)
            throw new Error(`HTTP ${msg.get_status()}`);
        const data = JSON.parse(new TextDecoder().decode(bytes.get_data()));
        data.fetchedAt = Date.now();
        this._apply(data);

        const dir = this._file.get_parent().get_path();
        GLib.mkdir_with_parents(dir, 0o700);
        const out = JSON.stringify({date: this._date, fetchedAt: this._fetchedAt, rates: this._rates});
        await this._file.replace_contents_bytes_async(new GLib.Bytes(new TextEncoder().encode(out)),
            null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, this._cancellable);
    }

    destroy() {
        this._cancellable.cancel();
        this._session?.abort();
        this._session = null;
        this._onUpdated = null;
    }
}
