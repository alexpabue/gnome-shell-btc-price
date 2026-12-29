// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 alexpabue

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

const API_URL =
    'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=eur,usd&include_24hr_change=true';
const REFRESH_INTERVAL_SECONDS = 60;
const HTTP_TIMEOUT_SECONDS = 15;

const CURRENCIES = {
    eur: {code: 'EUR', symbol: '€', label: 'EUR (€)'},
    usd: {code: 'USD', symbol: '$', label: 'USD ($)'},
};

const BtcPriceIndicator = GObject.registerClass(
class BtcPriceIndicator extends PanelMenu.Button {
    constructor(extension) {
        super(0.0, extension.metadata.name);

        this._settings = extension.getSettings();
        this._httpSession = new Soup.Session({timeout: HTTP_TIMEOUT_SECONDS});
        this._httpSession.user_agent = 'gnome-shell-btc-price/1.0';
        this._cancellable = new Gio.Cancellable();
        this._timeoutId = null;

        this._lastData = null;
        this._lastPrices = {eur: null, usd: null};
        this._priceDirections = {eur: null, usd: null};
        this._formatters = {
            eur: new Intl.NumberFormat(undefined, {
                style: 'currency',
                currency: 'EUR',
                maximumFractionDigits: 0,
            }),
            usd: new Intl.NumberFormat(undefined, {
                style: 'currency',
                currency: 'USD',
                maximumFractionDigits: 0,
            }),
        };
        this._timeFormatter = new Intl.DateTimeFormat(undefined, {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
        });

        const box = new St.BoxLayout({
            style_class: 'btc-price-box panel-status-menu-box',
            y_align: Clutter.ActorAlign.CENTER,
        });

        const iconPath = `${extension.path}/icons/btc-symbolic.svg`;
        const icon = new St.Icon({
            gicon: Gio.icon_new_for_string(iconPath),
            style_class: 'system-status-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._label = new St.Label({
            text: `— ${CURRENCIES[this._getCurrency()].symbol}`,
            style_class: 'btc-price-label',
            y_align: Clutter.ActorAlign.CENTER,
        });

        box.add_child(icon);
        box.add_child(this._label);
        this.add_child(box);

        this._changeItem = new PopupMenu.PopupMenuItem('24h change: —', {
            reactive: false,
            can_focus: false,
        });
        this._updatedItem = new PopupMenu.PopupMenuItem('Updated: —', {
            reactive: false,
            can_focus: false,
        });
        this._updatedItem.label.add_style_class_name('btc-price-subtle');

        this._errorItem = new PopupMenu.PopupMenuItem('', {
            reactive: false,
            can_focus: false,
        });
        this._errorItem.label.add_style_class_name('btc-price-down');
        this._errorItem.visible = false;

        this.menu.addMenuItem(this._changeItem);
        this.menu.addMenuItem(this._updatedItem);
        this.menu.addMenuItem(this._errorItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._currencyItems = {};
        this._signalIds = [];

        for (const [key, info] of Object.entries(CURRENCIES)) {
            const item = new PopupMenu.PopupMenuItem(info.label);
            const id = item.connect('activate', () => {
                if (this._getCurrency() !== key)
                    this._settings.set_string('currency', key);
            });
            this._currencyItems[key] = item;
            this._signalIds.push({obj: item, id});
            this.menu.addMenuItem(item);
        }

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._refreshItem = new PopupMenu.PopupMenuItem('Refresh now');
        this._signalIds.push({
            obj: this._refreshItem,
            id: this._refreshItem.connect('activate', () => {
                this._fetchPrice();
            }),
        });
        this.menu.addMenuItem(this._refreshItem);

        this._signalIds.push({
            obj: this._settings,
            id: this._settings.connect('changed::currency', () => {
                this._updateCurrencyOrnaments();
                if (this._lastData)
                    this._renderCurrency(this._getCurrency());
                else
                    this._label.text = `— ${CURRENCIES[this._getCurrency()].symbol}`;
            }),
        });

        this._updateCurrencyOrnaments();
        this._fetchPrice();
        this._timeoutId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            REFRESH_INTERVAL_SECONDS,
            () => {
                this._fetchPrice();
                return GLib.SOURCE_CONTINUE;
            }
        );
    }

    _getCurrency() {
        const value = this._settings.get_string('currency');
        return CURRENCIES[value] ? value : 'eur';
    }

    _updateCurrencyOrnaments() {
        const active = this._getCurrency();
        for (const [key, item] of Object.entries(this._currencyItems)) {
            item.setOrnament(
                key === active ? PopupMenu.Ornament.DOT : PopupMenu.Ornament.NONE
            );
        }
    }

    _fetchPrice() {
        const message = Soup.Message.new('GET', API_URL);
        if (!message) {
            this._showError('Invalid API URL');
            return;
        }

        const cancellable = this._cancellable;
        this._httpSession.send_and_read_async(
            message,
            GLib.PRIORITY_DEFAULT,
            cancellable,
            (session, result) => {
                try {
                    const bytes = session.send_and_read_finish(result);
                    if (cancellable.is_cancelled())
                        return;

                    const status = message.get_status();
                    if (status !== Soup.Status.OK) {
                        this._showError(`HTTP ${status} from CoinGecko`);
                        return;
                    }

                    const data = bytes.get_data();
                    if (!data) {
                        this._showError('Empty response');
                        return;
                    }

                    const text = new TextDecoder('utf-8').decode(data);
                    const json = JSON.parse(text);
                    const btc = json?.bitcoin;

                    if (typeof btc?.eur !== 'number' || typeof btc?.usd !== 'number') {
                        this._showError('Unexpected API response');
                        return;
                    }

                    this._recordMarketData(btc);
                } catch (e) {
                    if (cancellable.is_cancelled())
                        return;

                    this._showError(e.message ?? 'Fetch failed');
                }
            }
        );
    }

    _recordMarketData(btc) {
        for (const key of Object.keys(CURRENCIES)) {
            const price = btc[key];
            const prev = this._lastPrices[key];
            const change24h = btc[`${key}_24h_change`];

            if (prev !== null) {
                if (price > prev)
                    this._priceDirections[key] = 'up';
                else if (price < prev)
                    this._priceDirections[key] = 'down';
            } else if (typeof change24h === 'number') {
                if (change24h > 0)
                    this._priceDirections[key] = 'up';
                else if (change24h < 0)
                    this._priceDirections[key] = 'down';
            }

            this._lastPrices[key] = price;
        }

        this._lastData = btc;
        const now = this._timeFormatter.format(new Date());
        this._updatedItem.label.text = `Updated: ${now}`;
        this._errorItem.visible = false;

        this._renderCurrency(this._getCurrency());
    }

    _renderCurrency(currency) {
        const price = this._lastData[currency];
        const change24h = this._lastData[`${currency}_24h_change`];
        const direction = this._priceDirections[currency];

        this._label.text = this._formatters[currency].format(price);
        this._label.remove_style_class_name('btc-price-up');
        this._label.remove_style_class_name('btc-price-down');
        if (direction === 'up')
            this._label.add_style_class_name('btc-price-up');
        else if (direction === 'down')
            this._label.add_style_class_name('btc-price-down');

        this._changeItem.label.remove_style_class_name('btc-price-up');
        this._changeItem.label.remove_style_class_name('btc-price-down');

        if (typeof change24h === 'number') {
            const sign = change24h >= 0 ? '+' : '';
            this._changeItem.label.text = `24h change: ${sign}${change24h.toFixed(2)}%`;
            this._changeItem.label.add_style_class_name(
                change24h >= 0 ? 'btc-price-up' : 'btc-price-down'
            );
        } else {
            this._changeItem.label.text = '24h change: —';
        }
    }

    _showError(reason) {
        if (!this._lastData)
            this._label.text = 'Err';

        this._errorItem.label.text = `Error: ${reason}`;
        this._errorItem.visible = true;
    }

    destroy() {
        if (this._timeoutId !== null) {
            GLib.Source.remove(this._timeoutId);
            this._timeoutId = null;
        }

        if (this._cancellable !== null) {
            this._cancellable.cancel();
            this._cancellable = null;
        }

        if (this._httpSession !== null) {
            this._httpSession.abort();
            this._httpSession = null;
        }

        for (const {obj, id} of this._signalIds)
            obj.disconnect(id);
        this._signalIds = [];

        this._settings = null;

        super.destroy();
    }
});

export default class BtcPriceExtension extends Extension {
    enable() {
        this._indicator = new BtcPriceIndicator(this);
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    disable() {
        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
    }
}
