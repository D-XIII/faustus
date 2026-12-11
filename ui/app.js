// poe-pricecheck UI: Waytrade's price check panel (assets/ui/price_check.rml
// + the model built in src/ui.cpp), redone in HTML for an X11 window.
//
// The Python shell (pricecheck/app.py) talks to poe-waytrade-daemon and
// calls window.pc.show(itemText, replyText). We ask it for more over
// window.webkit.messageHandlers.bridge (or a stub, in the browser test page).
"use strict";

const SMALL_ID = "exalted", SMALL_NAME = "Exalted Orb", SMALL_SUFFIX = "ex";  // PoE2
const PREVIEW_CELL = 47;

// ---------------------------------------------------------------- bridge

let nextReq = 1;
const pending = new Map();

function post(msg) {
    const h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.bridge;
    if (h) h.postMessage(JSON.stringify(msg));
    else if (window.testBridge) window.testBridge(msg);
}

// A daemon request: resolves with its raw reply text.
function request(text) {
    const id = nextReq++;
    return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        post({ type: "req", id, text });
    });
}

// ---------------------------------------------------------------- parsing

function parseWeek(field) {
    if (!field) return null;
    const [change, days] = field.split(";");
    if (days === undefined) return null;
    return { change: parseFloat(change), data: days.split(",").map(d => (d === "" ? null : parseFloat(d))) };
}

function parseReply(text) {
    const r = {
        status: "", message: "", title: "", subtitle: "", league: "", age: -1,
        prices: [], filters: [], options: {}, listings: [], searched: false,
        summary: null, total: "", url: "",
        map_stats: [], map_mods: [], profile: 1, art: null, matched: "",
    };
    let cur = null;
    for (const line of text.split("\n")) {
        if (!line) continue;
        const [key, ...f] = line.split("\t");
        switch (key) {
        case "status": r.status = f[0]; break;
        case "message": r.message = f[0] || ""; break;
        case "title": r.title = f[0] || ""; break;
        case "subtitle": r.subtitle = f[0] || ""; break;
        case "league": r.league = f[0] || ""; break;
        case "age": r.age = parseInt(f[0], 10); break;
        case "price":
            r.prices.push({
                label: f[0] || "", chaos: parseFloat(f[1]), divine: parseFloat(f[2]),
                listings: f[3] || "", unique: f[4] || "", week: parseWeek(f[5]), history: f[6] || "",
            });
            break;
        case "filter":
            r.filters.push({
                index: parseInt(f[0], 10), enabled: f[1] === "1", label: f[2] || "", min: f[3] || "",
                lo: parseFloat(f[4]), hi: parseFloat(f[5]), step: parseFloat(f[6]) || 1,
                max_roll: f[7] === "1", section: f[8] || "", max: f[9] || "", tier: parseInt(f[10], 10) || 0,
                roll: f[11] || "", column: f[12] || "", draw_slider: f[13] === "1",
            });
            break;
        case "option":
            if (f[0] === "base") r.options.base = { type: f[1] || "", category: f[2] || "" };
            else r.options[f[0]] = f[1];
            break;
        case "searched": r.searched = f[0] === "1"; break;
        case "summary":
            r.summary = { amount: f[0], currency: f[1], currency_id: f[2], chaos: parseFloat(f[3]),
                          range: f[4] || "", capped: f[5] === "1" };
            break;
        case "listing":
            cur = { amount: f[0], currency: f[1], chaos: parseFloat(f[2]), age: f[3] || "",
                    count: parseInt(f[4], 10) || 1, currency_id: f[5] || "", preview: [], values: {} };
            r.listings.push(cur);
            break;
        case "preview": if (cur) cur.preview.push({ kind: f[0], text: f[1] || "", tier: parseInt(f[2], 10) || 0 }); break;
        case "value": if (cur) cur.values[parseInt(f[0], 10)] = f[1] || ""; break;
        case "total": r.total = f[0] || ""; break;
        case "stat": r.map_stats.push({ label: f[0] || "", value: f[1] || "", by_profile: f.slice(2) }); break;
        case "mod": r.map_mods.push({ key: f[0] || "", text: f[1] || "", marks: (f[2] || "---").padEnd(3, "-") }); break;
        case "profile": r.profile = parseInt(f[0], 10) || 1; break;
        case "url": r.url = f[0] || ""; break;
        // An unidentified unique whose base has several arts (its size in
        // cells), and which one the art match found ("A / B" when alike).
        case "art": r.art = { w: parseInt(f[0], 10) || 0, h: parseInt(f[1], 10) || 0 }; break;
        case "matched": r.matched = f[0] || ""; break;
        }
    }
    if (r.title === "Divine Orb") for (const p of r.prices) p.divine_orb = true;
    return r;
}

// ---------------------------------------------------------------- formatting (ui.cpp)

const fmt = (v, d) => v.toFixed(d);
function thousands(digits) {
    if (!/^\d+$/.test(digits)) return digits;
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
const amountText = v => (v < 10 ? fmt(v, 1) : thousands(fmt(v, 0)));
const chaosText = v => amountText(v) + SMALL_SUFFIX;
const capitalized = s => (s && s[0] >= "a" && s[0] <= "z" ? s[0].toUpperCase() + s.slice(1) : s);
const joined = parts => parts.filter(p => p).join(" · ");
const thin = listed => listed !== "" && parseInt(listed, 10) < 5;
const inDivines = p => p.divine >= 1.0 && !p.divine_orb;
const priceIcon = p => (inDivines(p) ? "divine" : SMALL_ID);

function fillWeek(r, p) {
    const w = p.week;
    if (!w) return;
    const known = w.data.filter(d => d !== null).length;
    const start = 1 + w.change / 100;
    if (known < 3 || start <= 0) return;
    const divine = inDivines(p);
    const now = divine ? p.divine : p.chaos;
    const unit = divine ? " div" : SMALL_SUFFIX;
    let lo = 0, hi = 0, first = true;
    const pts = [], labels = [];
    const n = w.data.length;
    w.data.forEach((d, i) => {
        const ago = n - 1 - i;
        const day = ago === 0 ? "today" : ago === 1 ? "yesterday" : ago + " days ago";
        if (d === null) { pts.push(null); labels.push(day + " · no listings"); return; }
        const v = now * (1 + d / 100) / start;
        lo = first ? v : Math.min(lo, v); hi = first ? v : Math.max(hi, v); first = false;
        pts.push(d);
        labels.push(day + " · " + amountText(v) + unit);
    });
    r.week = pts;
    r.week_labels = labels;
    r.week_up = w.change >= 0;
    r.week_change = (r.week_up ? "▲ " : "▼ ") + fmt(Math.abs(w.change), 0) + "%";
    r.week_days = known < 7 ? known + " of 7 days" : "7 days";
    r.week_dashed = known < 7 || thin(p.listings);
    r.week_foot = "low " + amountText(lo) + " · high " + amountText(hi) + unit;
}

function placeWeeks(rows, n) {
    const one = n === 1 || (n === 2 && rows[1].label.startsWith("Stack of"));
    if (one && !compactGraph) { if (rows[n - 1].week) rows[n - 1].week_big = true; return; }
    for (let i = 0; i < n; i++) {
        const r = rows[i];
        if (!r.week) continue;
        r.week_mini = true;
        r.week_after = joined([" 7d", r.week_days === "7 days" ? "" : r.week_days, r.meta]);
    }
}

// The large graph's range (ui.cpp range_weeks/fill_history): the week, the
// last 30 days, or the whole league, from the daemon's HISTORY, cycled by
// clicking the change badge.
const histories = new Map();   // history ref -> { values, counts }
let weekRange = 0, historyLoading = "";
const weekRanges = days => [0].concat(days > 30 ? [1] : [], days > 7 ? [2] : []);

function fillHistory(r, p, h, days, league, quantity) {
    const n = Math.min(days, h.values.length), from = h.values.length - n;
    const divine = inDivines(p);
    const per = (divine && p.chaos > 0 ? p.divine / p.chaos : 1) * quantity;
    const unit = divine ? " div" : SMALL_SUFFIX;
    const pts = [], labels = [];
    let first = null, last = null, lo = null, hi = null, known = 0;
    for (let i = from; i < h.values.length; i++) {
        const ago = h.values.length - 1 - i;
        const day = ago === 0 ? "today" : ago === 1 ? "yesterday" : ago + " days ago";
        if (h.values[i] === null) { pts.push(null); labels.push(day + " · no listings"); continue; }
        const v = h.values[i] * per;
        pts.push(v);
        let label = day + " · " + amountText(v) + unit;
        if (h.counts[i]) label += " · " + thousands(fmt(h.counts[i], 0)) + " listed";
        labels.push(label);
        if (first === null) first = v;
        last = v; known++;
        lo = lo === null ? v : Math.min(lo, v); hi = hi === null ? v : Math.max(hi, v);
    }
    if (known < 2 || first <= 0) return;
    const change = (last / first - 1) * 100;
    r.week = pts; r.week_labels = labels;
    r.week_up = change >= 0;
    r.week_change = (r.week_up ? "▲ " : "▼ ") + fmt(Math.abs(change), 0) + "%";
    r.week_foot = "low " + amountText(lo) + " · high " + amountText(hi) + unit;
    r.week_dashed = thin(p.listings);
    r.week_days = league ? "League · " + n + " days" : n + " days";
}

function rangeWeeks(rows, prices) {
    rows.forEach((r, i) => {
        if (!r.week_big || !r.history_ref || i >= prices.length) return;
        const h = histories.get(r.history_ref);
        r.week_cycles = !h || weekRanges(h.values.length).length > 1;
        r.week_loading = !h && historyLoading === r.history_ref;
        if (r.week_loading) r.week_days = "loading…";
        let quantity = 1;
        if (i > 0 && r.label.startsWith("Stack of") && prices[0].chaos > 0) quantity = prices[i].chaos / prices[0].chaos;
        if (h && weekRange === 1) fillHistory(r, prices[i], h, 30, false, quantity);
        if (h && weekRange === 2) fillHistory(r, prices[i], h, h.values.length, true, quantity);
    });
}

function cycleWeekRange(ref) {
    if (!ref) return;
    const advance = () => {
        const ranges = weekRanges(histories.get(ref).values.length);
        weekRange = ranges[(ranges.indexOf(weekRange) + 1) % ranges.length];
        render();
    };
    if (histories.has(ref)) return advance();
    if (historyLoading) return;
    historyLoading = ref; render();
    request("HISTORY\n" + ref).then(text => {
        historyLoading = "";
        const values = [], counts = [];
        for (const line of text.split("\n")) {
            const [k, v] = line.split("\t");
            if (k === "history") v.split(",").forEach(x => values.push(x === "" ? null : parseFloat(x)));
            if (k === "counts") v.split(",").forEach(x => counts.push(x === "" ? 0 : parseFloat(x)));
        }
        if (values.length) { histories.set(ref, { values, counts }); advance(); } else render();
    }).catch(() => { historyLoading = ""; render(); });
}

function ninjaRow(p) {
    const r = { label: p.label === "" ? "poe.ninja" : capitalized(p.label), meta: "", tag: "", main: "", sub: "",
                icon: "", note: "", pick: -1 };
    const divine = inDivines(p);
    const amount = amountText(divine ? p.divine : p.chaos);
    const id = priceIcon(p);
    if (icons.has(id)) { r.main = amount; r.icon = id; }
    else { r.main = amount + (divine ? " div" : SMALL_SUFFIX); wantIcon(id); }
    if (divine) r.sub = chaosText(p.chaos);
    fillWeek(r, p);
    r.history_ref = p.history;
    return r;
}

// ---------------------------------------------------------------- icons

const icons = new Map();      // id or URL -> data URL
const iconWanted = new Set();
function wantIcon(id) {
    if (!id || icons.has(id) || iconWanted.has(id)) return;
    iconWanted.add(id);
    request("ICON\n" + id).then(text => {
        const m = /png[\t ]+(\S+)/.exec(text);
        if (m) { icons.set(id, "data:image/png;base64," + m[1]); render(); }
    }).catch(() => {});
}

// ---------------------------------------------------------------- state

let S = null;   // { item, reply, stale, searching, error, base_only, ... }

function fromReply(item, reply, keep) {
    const s = {
        item, reply, stale: false, searching: false, error: "",
        base_only: reply.options.base_only === "1",
        corrupted: reply.options.corrupted || "any",
        status: reply.options.status || "instant",
        preset: reply.options.preset || "normal",
        six_link: reply.options.six_link === "1",
        unid: reply.options.unidentified === "1",
        orbs_only: reply.options.orbs_only === "1",
        filters: reply.filters.map(f => Object.assign({}, f)),
        other: null,   // the other view's reply (map check <-> price check)
    };
    if (keep) s.searching = false;
    return s;
}

window.pc = {
    // A new check: the item copied from the game and the daemon's PRICE reply.
    show(item, replyText) {
        S = fromReply(item, parseReply(replyText));
        SET = null;
        locked = false;
        weekRange = 0;
        render();
    },
    status(text, isError) {
        S = { item: "", reply: { status: "message", message: text, title: "", prices: [], filters: [], options: {},
                                 listings: [] }, statusOnly: true, error: isError ? text : "" };
        render();
    },
    reply(id, ok, text) {
        const p = pending.get(id);
        if (!p) return;
        pending.delete(id);
        ok ? p.resolve(text) : p.reject(new Error(text));
    },
    setMaxHeight(h) { maxHeight = h; render(); },
    // The art match's reply (MATCHART) for `item`: one unique, checked as
    // that one; several that look alike, the list narrowed to them.
    artMatch(item, text) {
        if (!S || S.item !== item || S.reply.status !== "ok") return;
        const r = parseReply(text);
        if (r.status !== "ok" || !r.matched) return;
        if (!r.matched.includes(" / ")) { checkAs(r.matched, "matched by art", locked); return; }
        const keep = S.other;
        S = fromReply(item, r);
        S.other = keep;
        S.note = "matched by art";
        render();
    },
    // Faustus's own settings (pricecheck/config.py).
    setConfig(v) {
        CFG = v;
        if (SET) {
            if (v.error) { SET.note = v.error; SET.noteError = true; }
            else if (SET.cfgSaving) { SET.note = "Saved"; SET.noteError = false; }
            SET.cfgSaving = false;
            render();
        }
    },
    setLocked(v) { locked = v; const el = document.querySelector(".hint"); if (el) el.textContent = hintText(); },
};
let locked = false;
let CFG = null;   // Faustus's settings: { values, pinned, choices, scale_range, path }
const hintText = () => (S && S.reply && S.reply.status === "map" ? "Click a mod to mark it \u00b7 right-click to go back"
                        : S && S.reply && S.reply.status === "ok" && S.reply.prices.some(p => p.unique) ? "Click a unique to search for it"
                        : locked ? "Click \u00d7 or in the game to close" : "Move away to close");
let maxHeight = 0;

// ---------------------------------------------------------------- actions

function tradeBody() {
    const enabled = S.filters.filter(f => f.enabled).map(f => f.index + ":" + f.min + ":" + f.max).join(",");
    return [enabled, S.base_only || S.preset === "base" ? "base" : "category", S.corrupted, S.preset, S.status,
            S.six_link ? "6" : "any", S.unid ? "unid" : "any", S.orbs_only ? "orbs" : "any"].join("\n") + "\n" + S.item;
}

function search() {
    if (S.searching) return;
    S.searching = true; S.error = ""; render();
    const sent = S;
    request("TRADE\n" + tradeBody()).then(text => {
        if (S !== sent) return;
        const reply = parseReply(text);
        if (reply.status !== "trade") {
            S.searching = false; S.error = reply.message || reply.status; render(); return;
        }
        S = fromReply(sent.item, reply);
        render();
    }).catch(e => { if (S === sent) { S.searching = false; S.error = String(e.message || e); render(); } });
}

function openTrade() { request("TRADEOPEN\n" + tradeBody()).catch(() => {}); }
// "On the trade site" (trade_mode): nothing is searched from the panel.
const siteOnly = () => !!(CFG && CFG.values.trade_mode === "site");

function changed() { if (S.reply.searched) S.stale = true; render(); }

function prepare(preset) {
    const sent = S;
    request("PREPARE\n" + preset + "\n" + S.item).then(text => {
        if (S !== sent) return;
        const reply = parseReply(text);
        if (reply.status === "trade") { S = fromReply(sent.item, reply); S.preset = preset; render(); }
    }).catch(() => {});
}

const actions = {
    close: () => post({ type: "close" }),
    search() { siteOnly() ? openTrade() : search(); },
    open_trade: openTrade,
    toggle_filter(i) { const f = S.filters.find(f => f.index === i); f.enabled = !f.enabled; changed(); },
    toggle_base() { if (S.preset === "base") return; S.base_only = !S.base_only; changed(); },
    toggle_preset() { prepare(S.preset === "base" ? "normal" : "base"); },
    toggle_six_link() { S.six_link = !S.six_link; changed(); },
    toggle_unidentified() { S.unid = !S.unid; changed(); },
    toggle_corrupted() {
        S.corrupted = S.corrupted !== "any" ? "any" : S.reply.options.item_corrupted === "1" ? "yes" : "no";
        changed();
    },
    // An unidentified unique's candidates: search the one clicked, as if identified
    // (price_check.cpp check_as: its name under the rarity line).
    pick_unique(i) {
        const name = S.reply.prices[i] && S.reply.prices[i].unique;
        if (name) checkAs(name, "", true);
    },
    week_range(_i, el) { cycleWeekRange(el.dataset.ref); },
    // Map check (ui.cpp sync_map, price_check.cpp cycle_mod/set_profile).
    cycle_mod(i, el, back) {
        const m = S.reply.map_mods[i], slot = S.reply.profile - 1, order = "-dwg";
        let at = order.indexOf(m.marks[slot]); if (at < 0) at = 0;
        const next = order[(at + (back ? 3 : 1)) % 4];
        m.marks = m.marks.slice(0, slot) + next + m.marks.slice(slot + 1);
        request("MAPMARK\n" + (slot + 1) + "\n" + next + "\n" + m.key).catch(() => {});
        render();
    },
    set_profile(p) {
        if (p === S.reply.profile) return;
        S.reply.profile = p; S.mapOrder = null;
        request("MAPPROFILE\n" + p).catch(() => {});
        render();
    },
    switch_view() {
        const cur = S, other = S.other;
        if (other) { other.other = cur; S = other; render(); return; }
        const kind = cur.reply.status === "map" ? "PRICE" : "MAPCHECK";
        request(kind + "\n" + cur.item).then(text => {
            if (S !== cur) return;
            S = fromReply(cur.item, parseReply(text));
            S.other = cur;
            render();
        }).catch(() => {});
    },
    toggle_orbs_only() { S.orbs_only = !S.orbs_only; S.stale = false; siteOnly() ? render() : search(); },
};

// An unidentified unique checked as the one named: its name under the rarity
// line, as if identified (price_check.cpp check_as).
function checkAs(name, note, lock) {
    const item = S.item.replace(/^(Rarity: [^\n]*\n)/m, "$1" + name + "\n");
    request("PRICE\n" + item).then(text => {
        window.pc.show(item, text);
        S.note = note;
        if (lock) { locked = true; window.pc.setLocked(true); }
        render();
    }).catch(() => {});
}

// A filter's bound, nudged a step by the wheel (no keyboard: the game keeps it).
function nudge(index, field, dir) {
    const f = S.filters.find(f => f.index === index);
    const cur = field === 0 ? f.min : f.max;
    const base = cur !== "" ? parseFloat(cur) : field === 1 ? parseFloat(f.min || f.lo) : f.lo;
    let v = base + dir * f.step;
    if (field === 0 && f.max !== "") v = Math.min(v, parseFloat(f.max));
    if (field === 1 && f.min !== "" && v < parseFloat(f.min)) { f.max = ""; changed(); return; }
    v = Math.max(0, v);
    const s = stepText(v, f.step);
    if (field === 0) f.min = s; else f.max = s;
    f.enabled = true;
    changed();
}
const stepText = (v, step) => (step < 1 ? String(Math.round(v / step) * step).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "") : String(Math.round(v)));

// ---------------------------------------------------------------- rendering

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const cls = (...c) => c.filter(x => x).join(" ");
const iconImg = (id, klass) => (icons.has(id) ? `<img class="${klass}" src="${icons.get(id)}">` : "");

function sparkline(klass, pts, labels, dashed, baseline) {
    return `<sparkline class="${klass}" data-points="${esc(JSON.stringify(pts))}" data-labels="${esc(JSON.stringify(labels))}"`
         + ` data-dashed="${dashed ? 1 : ""}" data-baseline="${baseline ? 1 : ""}"></sparkline>`;
}

function priceRowsHtml(rows) {
    return rows.map(r => {
        const pick = r.pick >= 0 ? ` data-act="pick_unique" data-i="${r.pick}"` : "";
        let h = `<div class="${cls("price-row week-scope", r.answer && "answer", r.rule && "rule", r.stale && "stale",
                                    r.pick >= 0 && "pick", r.week_mini && "week-row")}"${pick}>`;
        h += `<div class="pr-text"><div class="pr-label">${esc(r.label)}</div>`;
        if (r.meta || r.tag || r.week_mini) {
            h += `<div class="pr-meta">`;
            if (!r.week_mini) h += `<div class="pr-meta-text week-normal">${esc(r.meta)}</div>`;
            else h += `<div class="pr-meta-text week-normal"><span class="${r.week_up ? "week-change up" : "week-change down"}">${esc(r.week_change)}</span>${esc(r.week_after)}</div>`;
            h += `<div class="pr-meta-text week-reading"></div>`;
            if (r.tag) h += `<div class="tag">${esc(r.tag)}</div>`;
            h += `</div>`;
        }
        h += `</div>`;
        if (r.week_mini) h += sparkline("spark-mini", r.week, r.week_labels, r.week_dashed, false);
        if (r.main) {
            h += `<div class="pr-value"><div class="pr-amount">${esc(r.main)}</div>`;
            if (r.icon) h += `<div class="pr-icon-box">${iconImg(r.icon, "pr-icon")}</div>`;
            if (r.sub) h += `<div class="pr-sub">· ${esc(r.sub)}</div>`;
            h += `</div>`;
        } else h += `<div class="pr-note">${esc(r.note)}</div>`;
        h += `</div>`;
        if (r.week_big) {
            h += `<div class="${cls("trend", r.stale && "stale")}"><div class="trend-chart week-scope">`
               + sparkline("spark-big", r.week, r.week_labels, r.week_dashed, true)
               + `<div class="trend-foot week-normal">${esc(r.week_foot)}</div><div class="trend-foot week-reading"></div></div>`
               + `<div class="${cls("trend-side", r.week_cycles && "cycles", r.week_loading && "loading")}" data-act="week_range" data-ref="${esc(r.history_ref || "")}"><div class="${r.week_up ? "trend-badge up" : "trend-badge down"}">${esc(r.week_change)}</div>`
               + `<div class="trend-days">${esc(r.week_days)}</div></div></div>`;
        }
        return h;
    }).join("");
}

function headHtml(rep) {
    const rarity = rarityOf(S.item);
    const lines = S.item.split("\n");
    // The item's name and base, as in the game's tooltip (rarity line, then name, then base).
    const ri = lines.findIndex(l => l.startsWith("Rarity:"));
    let name = "", base = rep.title || "";
    if (ri >= 0) {
        const n1 = (lines[ri + 1] || "").trim(), n2 = (lines[ri + 2] || "").trim();
        if (n2 && n2 !== "--------" && (rarity === "rare" || rarity === "unique")) { name = n1; base = n2; }
        else base = n1 || base;
    }
    let h = `<div id="head"><div id="close" data-act="close">×</div><div id="gear" data-act="open_settings"><img src="gear.png"></div>`;
    if (name) h += `<div class="${cls("title", rarity)}">${esc(name)}</div>`;
    h += `<div class="${cls(name ? "base" : "title", rarity)}">${esc(base)}</div>`;
    // "Rare · Boots · ilvl 82", but just "Stackable Currency" (ui.cpp).
    const klass = (/^Item Class: (.+)$/m.exec(S.item) || [])[1] || "";
    const rar = (/^Rarity: (.+)$/m.exec(S.item) || [])[1] || "";
    const ilvl = (/^Item Level: (\d+)/m.exec(S.item) || [])[1] || "";
    let sub = rep.subtitle || (!rar || klass.includes(rar) ? klass : rar + " · " + klass);
    if (ilvl && !rep.subtitle) sub += " · ilvl " + ilvl;
    if (S.note) sub += " · " + S.note;
    if (sub) h += `<div class="subtitle">${esc(sub)}</div>`;
    return h + `</div>`;
}

function rarityOf(item) {
    const m = /^Rarity: (\w+)/m.exec(item || "");
    if (!m) return "";
    const r = m[1].toLowerCase();
    if (/^Item Class: (Skill Gems|Support Gems|Uncut)/m.test(item) || r === "gem") return "gem";
    return ["normal", "magic", "rare", "unique", "currency"].includes(r) ? r : "currency";
}

function render() {
    const panel = document.getElementById("panel");
    document.body.id = SET ? "settings" : "";
    if (SET) { panel.innerHTML = settingsHtml(); return afterRender(); }
    if (!S) { panel.innerHTML = ""; return; }
    if (S.statusOnly) {
        panel.innerHTML = `<div id="head"><div id="close" data-act="close">×</div><div class="title currency">Price check</div></div>`
                        + `<div class="${cls("status", S.error && "error")}">${esc(S.reply.message)}</div>`;
        return afterRender();
    }
    const rep = S.reply;
    let h = headHtml(rep) + `<div id="scroll">`;

    if (rep.status === "ok") {
        const rows = rep.prices.map(ninjaRow);
        rows.forEach((r, i) => {
            if (rep.prices[i].unique) r.pick = i;
            r.answer = rows.length === 1 || r.label.startsWith("Stack of");
            r.rule = r.answer && i > 0;
        });
        if (rows.length) { placeWeeks(rows, rows.length); rangeWeeks(rows, rep.prices); }
        const listed = rep.prices.length ? rep.prices[0].listings : "";
        const named = rows.some(r => r.label === "poe.ninja");
        const foot = joined([listed ? thousands(listed) + " listed" : "", named ? "" : "poe.ninja", rep.league,
                             rep.age >= 0 ? rep.age + " min ago" : ""]);
        h += `<div class="price-card alone">${priceRowsHtml(rows)}`;
        if (foot) h += `<div class="pr-meta pr-foot"><div class="pr-meta-text">${esc(foot)}</div>${thin(listed) ? `<div class="tag">thin</div>` : ""}</div>`;
        h += `</div>`;
    } else if (rep.status === "map") {
        h += mapHtml(rep);
    } else if (rep.status === "trade") {
        h += tradeHtml(rep);
    } else {
        const msg = rep.message || ({ not_found: "No price found for this item.", unsupported: "This item can't be priced.",
                                      loading: "Prices are still loading…", error: "Error" }[rep.status] || rep.status);
        h += `<div class="${cls("status", rep.status === "error" && "error")}">${esc(msg)}</div>`;
    }
    h += `</div><div class="hint">${hintText()}</div>`;
    panel.innerHTML = h;
    afterRender();
}

function tradeHtml(rep) {
    let h = "";
    // poe.ninja (a unique's) above the trade estimate.
    const rows = rep.prices.map(ninjaRow);
    if (rows.length) {
        const listed = rep.prices[0].listings;
        const last = rows[rows.length - 1];
        last.meta = joined([listed ? thousands(listed) + " listed" : "", rows[0].label === "poe.ninja" ? "" : "poe.ninja",
                            rarityOf(S.item) === "unique" ? "rolls not counted" : ""]);
        if (thin(listed)) last.tag = "thin";
        placeWeeks(rows, rows.length);
        rangeWeeks(rows, rep.prices);
    }
    const trade = { label: "Trade", answer: true, rule: rows.length > 0, main: "", sub: "", icon: "", meta: "", tag: "", note: "" };
    const nListed = rep.listings.reduce((a, l) => a + l.count, 0);
    if (rep.summary && !S.searching) {
        const s = rep.summary;
        const amount = (s.capped ? "≤ " : "") + s.amount;
        if (icons.has(s.currency_id)) { trade.main = amount; trade.icon = s.currency_id; }
        else { trade.main = amount + " " + s.currency; wantIcon(s.currency_id); }
        if (s.chaos >= 0.1 && s.currency !== SMALL_NAME) trade.sub = chaosText(s.chaos);
        let range = s.range;
        const suffix = " " + s.currency;
        if (range.length > suffix.length && range.endsWith(suffix)) range = range.slice(0, -suffix.length);
        trade.meta = nListed + " of " + thousands(rep.total) + " · " + range;
        trade.stale = S.stale;
    } else {
        trade.note = S.searching ? "Searching…" : !rep.searched ? "Search to price this item"
                   : rep.listings.length === 0 ? "No listings" : "No estimate";
    }
    rows.push(trade);
    h += `<div class="price-card">${priceRowsHtml(rows)}</div>`;

    // Options
    const o = rep.options;
    h += `<div class="options">`;
    if (o.base && o.base.category) {
        const baseOn = S.base_only || S.preset === "base";
        h += `<div class="${cls("base-toggle", baseOn ? "on" : "off", S.preset === "base" && "locked")}" data-act="toggle_base">${esc(o.base.type)}</div>`;
    }
    if (o.base_preset === "1") h += `<div class="${cls("toggle-chip preset", S.preset === "base" && "on")}" data-act="toggle_preset">Base item</div>`;
    if ("six_link" in o) h += `<div class="${cls("toggle-chip links", S.six_link && "on")}" data-act="toggle_six_link">6-link</div>`;
    if ("unidentified" in o) h += `<div class="${cls("toggle-chip unid", S.unid && "on")}" data-act="toggle_unidentified">Unidentified</div>`;
    if (isMapLike(S.item)) h += `<div class="toggle-chip view" data-act="switch_view">${"Map check"}</div>`;
    const ic = o.item_corrupted === "1";
    h += `<div class="${cls("toggle-chip corr", ic ? "yes" : "no", S.corrupted !== "any" && "on")}" data-act="toggle_corrupted">${ic ? "Corrupted" : "Uncorrupted"}</div>`;
    h += `</div>`;

    // Filters, grouped as in the panel.
    const has = sec => S.filters.some(f => f.section === sec);
    const top = S.preset === "base" ? "Base item" : has("weapon") ? "Weapon" : has("armour") ? "Armour" : has("map") ? "Waystone"
              : has("gem") ? "Gem" : "Item";
    const groups = [[top, []], ["Enchant", []], ["Implicit", []], ["Totals", []], ["Mods", []]];
    for (const f of S.filters) {
        const sec = f.section;
        const g = sec === "enchant" ? 1 : ["implicit", "exarch", "eater", "corruption"].includes(sec) ? 2 : sec === "total" ? 3
                : ["mod", "fractured", "crafted", "veiled", "desecrated"].includes(sec) ? 4 : 0;
        groups[g][1].push(f);
    }
    const rank = f => ({ exarch: 1, eater: 2, corruption: 3 }[f.section] || 0);
    groups[2][1].sort((a, b) => rank(a) - rank(b));
    h += `<div class="filters">`;
    for (const [label, fs] of groups) {
        if (!fs.length) continue;
        h += `<div><div class="section-label">${esc(label)}</div>`;
        for (const f of fs) h += filterHtml(f);
        h += `</div>`;
    }
    h += `</div>`;

    // Results
    h += `<div class="results">`;
    if (S.error) h += `<div class="error">${esc(S.error)}</div>`;
    if (!rep.searched) {
        h += siteOnly() ? `<div class="actions"><div class="button" data-act="open_trade">Search on the trade site</div></div>`
           : `<div class="actions"><div class="button" data-act="search">${S.searching ? "Searching…" : "Search"}</div>`
           + `<div class="button secondary" data-act="open_trade">Open on trade site</div></div>`;
    } else {
        if (S.stale) h += `<div class="stale-note">Filters changed. Search again to update.</div>`;
        h += listingsHtml(rep);
        h += `<div class="actions"><div class="${S.stale ? "button" : "button secondary"}" data-act="search">${S.searching ? "Searching…" : "Search again"}</div>`
           + `<div class="button secondary" data-act="open_trade">Open on trade site</div></div>`;
    }
    return h + `</div>`;
}

const MAP_CLASSES = ["Maps", "Misc Map Items", "Contracts", "Heist Contracts", "Blueprints", "Heist Blueprints",
                     "Expedition Logbooks", "Waystones"];
function isMapLike(item) {
    const klass = (/^Item Class: (.+)$/m.exec(item || "") || [])[1] || "";
    return MAP_CLASSES.includes(klass);
}

function mapHtml(rep) {
    const p = Math.min(3, Math.max(1, rep.profile));
    const rename = { "Item Quantity": "Quantity", "Item Rarity": "Rarity", "Monster Pack Size": "Pack size" };
    let deadly = 0, warnings = 0, good = 0, unmarked = 0;
    const mods = rep.map_mods.map((m, i) => {
        const mark = m.marks[p - 1];
        const u = { index: i, text: m.text, mark: "", tag: "" };
        if (mark === "d") { u.mark = "deadly"; u.tag = "Deadly"; deadly++; }
        else if (mark === "w") { u.mark = "warning"; u.tag = "Warning"; warnings++; }
        else if (mark === "g") { u.mark = "good"; u.tag = "Good"; good++; }
        else unmarked++;
        return u;
    });
    // Dangerous first; the order is kept while marking, so rows don't jump.
    if (!S.mapOrder || S.mapOrder.length !== mods.length) {
        const rank = u => ({ deadly: 0, warning: 1, good: 2 }[u.mark] ?? 3);
        S.mapOrder = mods.slice().sort((a, b) => rank(a) - rank(b) || a.index - b.index).map(u => u.index);
    }
    const count = (n, one, many) => n + " " + (n === 1 ? one : many);
    let verdict, kind;
    if (deadly || warnings) {
        kind = deadly ? "deadly" : "warning";
        verdict = joined([deadly ? count(deadly, "deadly mod", "deadly mods") : "", warnings ? count(warnings, "warning", "warnings") : ""]);
    } else { kind = "clean"; verdict = rep.map_mods.length ? "No dangerous mods" : "No mods"; }
    if (good) verdict += " · " + count(good, "good mod", "good mods");
    if (unmarked) verdict += " · " + count(unmarked, "unmarked", "unmarked");

    let h = `<div class="${cls("verdict", kind)}">${esc(verdict)}</div>`;
    if (rep.map_stats.length) {
        h += `<div class="chips">`;
        for (const st of rep.map_stats)
            h += `<div class="chip"><span class="chip-label">${esc(rename[st.label] || st.label)}</span> ${esc(st.by_profile[p - 1] || st.value)}</div>`;
        h += `</div>`;
    }
    const price = rep.prices[0];
    const mapPrice = price ? (price.divine >= 1 ? fmt(price.divine, price.divine >= 10 ? 0 : 1) + " div" : chaosText(price.chaos)) : "";
    h += `<div class="map-price"><div class="map-price-text">`
       + (mapPrice ? `<span class="map-price-value">≈ ${esc(mapPrice)}</span>${price.label ? `<span class="chip-label"> ${esc(price.label)}</span>` : ""}<span class="chip-label"> · poe.ninja</span>`
                   : `<span class="chip-label">No poe.ninja price</span>`)
       + `</div><div class="toggle-chip view" data-act="switch_view">Price check</div></div>`;
    h += `<div class="profiles"><span class="profiles-label">Profile</span>`;
    ["I", "II", "III"].forEach((n, i) => { h += `<div class="${cls("profile", p === i + 1 && "active")}" data-act="set_profile" data-i="${i + 1}">${n}</div>`; });
    h += `</div><div class="mods">`;
    for (const i of S.mapOrder) {
        const u = mods[i];
        h += `<div class="${cls("mapmod", u.mark)}" data-act="cycle_mod" data-i="${u.index}"><div class="mapmod-text">${esc(u.text)}</div><div class="mapmod-tag">${esc(u.tag)}</div></div>`;
    }
    return h + `</div>`;
}

// ---------------------------------------------------------------- settings
// Waytrade's settings page (settings.rml), the parts that apply here: the
// daemon keeps them (SETTINGS / SET), so they're shared with Waytrade.

let SET = null;          // { values, leagues, current, league, pinned, version, log, tab, armed, note, error }
let compactGraph = false;

function parseSettings(text) {
    const o = { values: {}, leagues: [], current: {}, league: "", pinned: "", version: "", log: "", profile: 1 };
    for (const line of text.split("\n")) {
        const [k, ...f] = line.split("\t");
        if (k === "setting") o.values[f[0]] = f[1] || "";
        else if (k === "league_option") o.leagues.push(f[0]);
        else if (k === "league_current") o.current[f[0]] = f[1];
        else if (k === "league") o.league = f[0];
        else if (k === "league_pinned") o.pinned = f[0];
        else if (k === "version") o.version = f[0];
        else if (k === "log") o.log = f[0];
        else if (k === "map_profile") o.profile = parseInt(f[0], 10) || 1;
        else if (k === "status" && f[0] !== "ok") o.error = f[0];
        else if (k === "message") o.message = f[0];
    }
    return o;
}

function loadSettings(open) {
    return request("SETTINGS\n").then(text => {
        const o = parseSettings(text);
        compactGraph = o.values.compact_graph === "on";
        if (open) SET = Object.assign(o, { tab: SET ? SET.tab : 0, armed: false, note: "" });
        render();
    }).catch(() => {});
}

function setSetting(key, value) {
    SET.values[key] = value;
    SET.note = "Saving…"; render();
    request("SET\n" + key + "\t" + value).then(text => {
        const o = parseSettings(text);
        if (o.error) { SET.note = o.message || o.error; SET.noteError = true; render(); return; }
        compactGraph = o.values.compact_graph === "on";
        SET = Object.assign(o, { tab: SET.tab, armed: false, note: "Saved", noteError: false });
        render();
    }).catch(e => { SET.note = String(e.message || e); SET.noteError = true; render(); });
}

Object.assign(actions, {
    open_settings() { loadSettings(true); },
    settings_close() { SET = null; render(); },
    settings_tab(i) { SET.tab = i; SET.armed = false; render(); },
    league_pick(_i, el) { setSetting("league", el.dataset.v); },
    settings_status(_i, el) { setSetting("status", el.dataset.v); },
    min_step(_i, el) {
        const v = Math.max(50, Math.min(100, parseInt(SET.values.min_percent || "90", 10) + parseInt(el.dataset.v, 10)));
        setSetting("min_percent", String(v));
    },
    toggle_setting(_i, el) { setSetting(el.dataset.k, el.dataset.v); },
    cfg_set(_i, el) { setConfig(el.dataset.k, el.dataset.v); },
    cfg_scale(_i, el) {
        const [lo, hi] = CFG.scale_range;
        const v = Math.max(lo, Math.min(hi, (parseInt(CFG.values.scale, 10) || 100) + parseInt(el.dataset.v, 10)));
        setConfig("scale", String(v));
    },
    settings_profile(p) {
        SET.profile = p; render();
        request("MAPPROFILE\n" + p).then(() => loadSettings(true)).catch(() => {});
    },
    map_reset() {
        if (!SET.armed) { SET.armed = true; render(); return; }
        SET.armed = false;
        request("MAPRESET\n" + SET.profile).then(() => { SET.note = "Profile reset"; SET.noteError = false; render(); }).catch(() => {});
    },
});

function settingsHtml() {
    const v = SET.values, tabs = ["Price check", "Waystone", "Faustus", "About"];
    const btn = (on, act, extra, label) => `<div class="${cls("button", on && "on")}" data-act="${act}"${extra}>${label}</div>`;
    const onOff = (key, label, desc) => `<div class="setting-row"><div class="setting-text"><div class="setting-name">${label}</div>`
        + `<div class="setting-desc">${desc}</div></div><div class="button-row toggle">`
        + btn(v[key] === "on", "toggle_setting", ` data-k="${key}" data-v="on"`, "On")
        + btn(v[key] !== "on", "toggle_setting", ` data-k="${key}" data-v="off"`, "Off") + `</div></div>`;
    let h = `<div id="settings-head"><div id="close" data-act="settings_close">×</div>`
          + `<div class="title currency">Faustus</div><div class="subtitle">Settings · Waytrade daemon ${esc(SET.version)}</div><div class="tabs">`;
    tabs.forEach((t, i) => { h += `<div class="${cls("tab", SET.tab === i && "on")}" data-act="settings_tab" data-i="${i}">${t}</div>`; });
    h += `</div></div><div id="scroll"><div class="settings-body">`;
    if (SET.tab === 0) {
        h += `<div class="group-label">League</div>`;
        if (!SET.pinned) {
            const choices = [["auto", "Current", SET.current.auto], ["auto-hardcore", "Current hardcore", SET.current["auto-hardcore"]]]
                .concat(SET.leagues.map(l => [l, l, ""]));
            h += `<div class="league-grid">`;
            for (const [val, label, now] of choices)
                h += `<div class="league-cell">${btn(v.league === val, "league_pick", ` data-v="${esc(val)}"`,
                      `<div>${esc(label)}</div>${now ? `<div class="league-now">${esc(now)}</div>` : ""}`)}</div>`;
            h += `</div><div class="setting-foot">"Current" and "Current hardcore" follow poe.ninja into each new league.</div>`;
        } else {
            h += `<div class="step-value fixed">${esc(SET.pinned)}</div><div class="setting-foot">Set by POE_LEAGUE, which overrides this.</div>`;
        }
        h += `<div class="group-label spaced">Trade searches count</div><div class="button-row">`
           + btn(v.status === "instant", "settings_status", ` data-v="instant"`, "Instant buyout")
           + btn(v.status === "available", "settings_status", ` data-v="available"`, "+ In person")
           + btn(v.status === "any", "settings_status", ` data-v="any"`, "Any seller") + `</div>`;
        h += `<div class="group-label spaced">Filters</div><div class="setting-row"><div class="setting-text">`
           + `<div class="setting-name">Default minimum</div><div class="setting-desc">How far below your roll a ticked filter starts</div></div>`
           + `<div class="stepper"><div class="step" data-act="min_step" data-v="5">−</div>`
           + `<div class="step-value">${100 - parseInt(v.min_percent || "90", 10)}%</div>`
           + `<div class="step" data-act="min_step" data-v="-5">+</div></div></div>`;
        h += `<div class="group-label spaced">poe.ninja</div>`
           + onOff("compact_graph", "Compact graph", "A single price's last week as a small graph in its row");
        h += `<div class="group-label spaced">Listings</div>`
           + onOff("orbs_only", "Exalted and divine only", "Listings priced in other currencies are left out");
    } else if (SET.tab === 1) {
        h += `<div class="group-label">Active profile</div><div class="button-row">`;
        ["I", "II", "III"].forEach((n, i) => { h += btn(SET.profile === i + 1, "settings_profile", ` data-i="${i + 1}"`, n); });
        h += `</div><div class="setting-foot">Each profile keeps its own marks; switch per build. The waystone check shows the same profile.</div>`
           + `<div class="group-label spaced">Marks</div><div class="setting-row"><div class="setting-text">`
           + `<div class="setting-name">Reset this profile</div><div class="setting-desc">Back to the default deadly and warning mods</div></div>`
           + `<div class="${cls("button", SET.armed && "warn")}" data-act="map_reset">${SET.armed ? "Click again to reset" : "Reset…"}</div></div>`;
    } else if (SET.tab === 2) {
        h += faustusHtml(btn);
    } else {
        const row = (l, val) => `<div class="about-row"><div class="about-label">${l}</div><div class="about-value">${esc(val)}</div></div>`;
        h += row("Prices for", SET.league) + row("Hotkey", keyLabel(cfgValue("hotkey", "ctrl+d")))
           + row("Wiki", keyLabel(cfgValue("wiki_hotkey", "off")))
           + row("Copy key", "Ctrl+Alt+C") + row("Daemon", "poe-waytrade-daemon " + SET.version)
           + row("Daemon log", SET.log) + row("Tool log", "journalctl --user | grep pricecheck")
           + row("Source", "github.com/D-XIII/faustus");
        h += `<div class="setting-foot">This product isn't affiliated with or endorsed by Grinding Gear Games in any way.</div>`;
    }
    h += `</div></div>`;
    const where = SET.tab === 2 ? "Saved in " + (CFG ? CFG.path : "~/.config/faustus") : "Saved for Waytrade too";
    h += `<div class="settings-foot"><div class="${cls("note", SET.noteError && "error")}">${esc(SET.note || where)}</div>`
       + `<div class="link" data-act="settings_close">Back</div></div>`;
    return h;
}

const cfgValue = (k, dflt) => (CFG && CFG.values[k]) || dflt;
const keyLabel = combo => combo === "off" ? "Off"
    : combo.split("+").map(k => k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1)).join("+");

function setConfig(key, value) {
    SET.note = "Saving…"; SET.noteError = false; SET.cfgSaving = true; render();
    post({ type: "config_set", key, value });
}

// The Faustus tab: the X11 tool's own settings (config.py). What isn't the
// price check itself is off until turned on (GGG's guidelines for tools).
const CHOICE_LABELS = { panel: "In the panel", site: "On the trade site" };
function faustusHtml(btn) {
    if (!CFG) return `<div class="setting-foot">Loading…</div>`;
    const v = CFG.values, pinned = k => CFG.pinned.includes(k);
    const label = c => CHOICE_LABELS[c] || keyLabel(c);
    const text = (name, desc) => `<div class="setting-text"><div class="setting-name">${name}</div><div class="setting-desc">${desc}</div></div>`;
    const choice = (key, name, desc) => {
        let h = `<div class="setting-row">${text(name, desc)}</div>`;
        if (pinned(key)) return h + `<div class="step-value fixed">${esc(label(v[key]))}</div>`
                                  + `<div class="setting-foot">Set by an environment variable, which overrides this.</div>`;
        h += `<div class="button-row">`;
        for (const c of CFG.choices[key]) h += btn(v[key] === c, "cfg_set", ` data-k="${key}" data-v="${c}"`, esc(label(c)));
        return h + `</div>`;
    };
    const onOff = (key, name, desc) => {
        const h = `<div class="setting-row">${text(name, desc)}`;
        if (pinned(key)) return h + `<div class="step-value fixed">${v[key] === "on" ? "On" : "Off"}</div></div>`;
        return h + `<div class="button-row toggle">` + btn(v[key] === "on", "cfg_set", ` data-k="${key}" data-v="on"`, "On")
                 + btn(v[key] !== "on", "cfg_set", ` data-k="${key}" data-v="off"`, "Off") + `</div></div>`;
    };
    const scale = parseInt(v.scale, 10) || 100;
    let h = `<div class="group-label">Price check</div>`
          + choice("hotkey", "Key", "Hover an item in the game and press it (grabbed only while the game is active)")
          + choice("trade_mode", "Trade searches", "On the trade site: Search opens it in your browser, nothing is searched from here")
          + onOff("autoclose", "Close when the mouse leaves", "Else it stays until × or a click in the game")
          + onOff("restore_clipboard", "Restore the clipboard", "Reads what it held before the copy and puts it back")
          + `<div class="setting-row">${text("Size", "For high resolution screens")}`
          + (pinned("scale") ? `<div class="step-value fixed">${scale}%</div>`
             : `<div class="stepper"><div class="step" data-act="cfg_scale" data-v="-10">−</div>`
               + `<div class="step-value">${scale}%</div><div class="step" data-act="cfg_scale" data-v="10">+</div></div>`)
          + `</div>`;
    h += `<div class="group-label spaced">Extras</div>`
       + `<div class="setting-foot">Off unless you turn them on: they go beyond the price check.</div>`
       + onOff("art_match", "Unidentified uniques by their art", "Reads the screen around the mouse once, at the key press, to tell which unique it is")
       + onOff("map_check", "Waystones open on their map check", "Else on their price; the panel switches between the two")
       + choice("wiki_hotkey", "Wiki key", "Opens the hovered item's page on poe2wiki.net")
       + onOff("escape", "Escape closes the panel", "Escape is taken from the game while the panel is open")
       + onOff("stash_scroll", "Ctrl+wheel changes stash tab", "Each notch sends one Left or Right arrow to the game");
    return h;
}

function filterHtml(f) {
    const hasSlider = f.draw_slider && f.hi > f.lo && f.min !== "";
    const pct = v => Math.max(0, Math.min(100, (v - f.lo) / (f.hi - f.lo) * 100));
    const split = f.min !== "";
    const tier = f.tier > 0 ? "T" + f.tier : "";
    let h = `<div class="${cls("filter", "sec-" + f.section, f.enabled ? "on" : "off")}">`;
    h += `<div class="filter-main" data-act="toggle_filter" data-i="${f.index}">`;
    h += `<div class="mod-cell"><div class="mod">${esc(f.label)}</div><div class="mod-full">${esc(f.label)}</div></div>`;
    h += `<div class="${cls("tier", tier)}">${tier}</div>`;
    if (split) {
        h += `<div class="bounds">`
           + `<div class="bound" data-wheel="0" data-i="${f.index}">${f.max_roll ? `<span class="star">★</span>` : ""}${esc(f.min)}</div>`
           + `<div class="bound-gap"></div>`
           + `<div class="${cls("bound", f.max === "" && "no-max")}" data-wheel="1" data-i="${f.index}">${esc(f.max === "" ? "max" : f.max)}</div>`
           + `</div>`;
    } else {
        h += `<div class="min">${f.max !== "" ? "≤ " + esc(f.max) : ""}</div>`;
    }
    h += `</div>`;
    if (hasSlider) {
        const minP = pct(parseFloat(f.min)), hasMax = f.max !== "", maxP = hasMax ? pct(parseFloat(f.max)) : 100;
        h += `<div class="slider-row"><div class="range" data-range="${f.index}"><div class="range-inner">`
           + `<div class="range-track"></div>`
           + `<div class="range-fill" style="left:${minP}%;width:${maxP - minP}%"></div>`
           + (f.roll !== "" ? `<div class="range-roll" style="left:${pct(parseFloat(f.roll))}%"></div>` : "")
           + `<div class="range-handle" style="left:${minP}%"></div>`
           + (hasMax ? `<div class="range-handle" style="left:${maxP}%"></div>` : "")
           + `</div></div></div>`;
    }
    return h + `</div>`;
}

function listingsHtml(rep) {
    const valueOf = (l, i) => l.values[i] || "";
    const varies = get => {
        const seen = new Set(rep.listings.map(get).filter(v => v !== ""));
        return seen.size > 1 || (seen.size === 1 && rep.listings.length === 1);
    };
    const cols = [];
    let more = 0;
    for (const f of S.filters) {
        if (f.section === "gem" || !varies(l => valueOf(l, f.index))) continue;
        if (cols.length < 3) cols.push(f); else more++;
    }
    const rows = rep.listings.map(l => listingModel(l, cols));
    const gemVar = k => {
        const seen = new Set(rows.map(r => r[k]).filter(v => v));
        return seen.size > 1 || (seen.size === 1 && rows.length === 1);
    };
    const gemLevel = gemVar("gem_level"), gemQuality = gemVar("gem_quality");

    let h = `<div class="${S.stale ? "listings stale" : "listings"}">`;
    if (rows.length || S.orbs_only) {
        h += `<div class="list-head"><div class="amount"><div class="price-head" data-act="toggle_orbs_only"><div>Price</div>`;
        if (S.orbs_only) { wantIcon(SMALL_ID); wantIcon("divine"); h += iconImg(SMALL_ID, "head-icon") + iconImg("divine", "head-icon"); }
        h += `<div class="col-full">${S.orbs_only ? "Only exalted and divine · click for any currency" : "Any currency · click for exalted and divine only"}</div></div></div>`;
        if (gemLevel) h += `<div class="col gem">Level</div>`;
        if (gemQuality) h += `<div class="col gem">Quality</div>`;
        for (const c of cols) h += `<div class="col head-col"><div class="col-name">${esc(c.column || c.label)}</div><div class="col-full">${esc(c.label)}</div></div>`;
        h += `<div class="count-cell">${more ? "+" + more : ""}</div><div class="age">Listed</div></div>`;
    }
    for (const u of rows) {
        h += `<div class="listing"><div class="amount"><div class="amount-value">${esc(u.price)}</div>`
           + (u.icon ? iconImg(u.icon, "cur-icon") : "")
           + (u.sub ? `<div class="amount-sub">· ${esc(u.sub)}</div>` : "") + `</div>`;
        if (gemLevel) h += `<div class="col gem">${esc(u.gem_level)}</div>`;
        if (gemQuality) h += `<div class="col gem">${esc(u.gem_quality)}</div>`;
        for (const v of u.cols) h += `<div class="col value">${esc(v)}</div>`;
        h += `<div class="count-cell">${u.count ? `<div class="count">${esc(u.count)}</div>` : ""}</div>`;
        h += `<div class="${cls("age", u.old && "old")}">${esc(u.age)}</div>`;
        if (u.has_preview) h += previewHtml(u);
        h += `</div>`;
    }
    if (!rows.length) h += `<div class="empty">No listings. Turn off a filter to widen the search.</div>`;
    return h + `</div>`;
}

function listingModel(l, cols) {
    const u = { price: l.amount, icon: "", sub: "", age: l.age, count: l.count > 1 ? "×" + l.count : "",
                gem_level: "", gem_quality: "", cols: [], old: false, lines: [], meta: "", name: "", base: "",
                rarity: "", item_icon: "", icon_w: 0, icon_h: 0 };
    if (icons.has(l.currency_id)) u.icon = l.currency_id;
    else { u.price += " " + l.currency; wantIcon(l.currency_id); }
    if (l.chaos >= 0.1 && l.currency !== SMALL_NAME) u.sub = chaosText(l.chaos);
    for (const p of l.preview) {
        if (p.kind !== "gem") continue;
        const m = /Level (\d+)/.exec(p.text); if (m) u.gem_level = m[1];
        const q = /(\d+%)/.exec(p.text); if (q) u.gem_quality = q[1];
    }
    for (const f of cols) u.cols.push(l.values[f.index] || "–");
    const age = parseInt(l.age, 10), unit = (/[^\d]/.exec(l.age) || [""])[0];
    u.old = unit === "d" || (unit === "h" && age >= 24);
    // fill_preview
    let ilvl = "", dps = "", sockets = "", before = false;
    for (const p of l.preview) {
        const k = p.kind;
        if (k === "rarity") u.rarity = p.text;
        else if (k === "name") u.name = p.text;
        else if (k === "base") u.base = p.text;
        else if (k === "ilvl" && u.rarity !== "gem") ilvl = "Item level " + p.text;
        else if (k === "gem") ilvl = p.text;
        else if (k === "dps") dps = p.text;
        else if (k === "sockets") sockets = p.text;
        else if (k === "quality") { u.lines.push({ kind: k, text: p.text, tier: "" }); u.lines.push({ kind: "divider", text: "", tier: "" }); }
        else if (k === "icon") { u.item_icon = p.text; wantIcon(p.text); }
        else if (k === "cells") {
            const [w, hh] = p.text.split(" ").map(x => parseInt(x, 10) || 1);
            u.icon_w = PREVIEW_CELL * Math.min(Math.max(w, 1), 4) * 0.7;
            u.icon_h = PREVIEW_CELL * Math.min(Math.max(hh, 1), 6) * 0.7;
        } else {
            const topk = k === "enchant" || k === "implicit";
            if (topk) before = true;
            else if (before) { u.lines.push({ kind: "divider", text: "", tier: "" }); before = false; }
            u.lines.push({ kind: k, text: p.text, tier: p.tier > 0 ? "T" + p.tier : "" });
        }
    }
    u.meta = [ilvl, sockets, dps].filter(x => x).join(" · ");
    u.has_preview = u.base !== "";
    u.more = l.count > 1 ? "+ " + (l.count - 1) + " more at this price" : "";
    return u;
}

function previewHtml(u) {
    let h = `<div class="preview">`;
    if (u.item_icon && icons.has(u.item_icon))
        h += `<div class="pv-art" style="width:${u.icon_w}px;height:${u.icon_h}px"><img src="${icons.get(u.item_icon)}" style="width:${u.icon_w}px;height:${u.icon_h}px"></div>`;
    if (u.name) h += `<div class="${cls("pv-name", u.rarity)}">${esc(u.name)}</div>`;
    h += `<div class="${cls("pv-name", u.rarity)}">${esc(u.base)}</div>`;
    if (u.meta) h += `<div class="pv-meta">${esc(u.meta)}</div>`;
    h += `<div class="pv-divider"></div>`;
    for (const p of u.lines)
        h += `<div class="${cls("pv-line", p.kind)}">${esc(p.text)}${p.tier ? `<span class="${cls("tier", p.tier)}"> [${p.tier}]</span>` : ""}</div>`;
    if (u.more) h += `<div class="pv-more">${esc(u.more)}</div>`;
    return h + `</div>`;
}

// ---------------------------------------------------------------- sparklines

function drawSparklines() {
    for (const el of document.querySelectorAll("sparkline")) {
        const pts = JSON.parse(el.dataset.points), labels = JSON.parse(el.dataset.labels);
        const w = el.clientWidth || 56, h = el.clientHeight || 20, pad = 2.5;
        const known = pts.map((v, i) => [i, v]).filter(p => p[1] !== null);
        if (known.length < 2) continue;
        let lo = Math.min(...known.map(p => p[1])), hi = Math.max(...known.map(p => p[1]));
        const baseline = el.dataset.baseline && lo <= 0 && hi >= 0;
        if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
        const X = i => pad + (w - 2 * pad) * i / (pts.length - 1);
        const Y = v => pad + (h - 2 * pad) * (1 - (v - lo) / (hi - lo));
        const line = known.map(([i, v], k) => (k ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1)).join(" ");
        const dashed = !!el.dataset.dashed;
        const [li, lv] = known[known.length - 1];
        let svg = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">`;
        if (!dashed) svg += `<path d="${line} L${X(li).toFixed(1)} ${h} L${X(known[0][0]).toFixed(1)} ${h} Z" fill="currentColor" fill-opacity="0.12"/>`;
        if (baseline) svg += `<line x1="0" x2="${w}" y1="${Y(0)}" y2="${Y(0)}" stroke="currentColor" stroke-opacity="0.3" stroke-dasharray="3 3" stroke-width="1"/>`;
        svg += `<path d="${line}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"`
             + (dashed ? ` stroke-dasharray="3 2.5" stroke-opacity="0.6"` : "") + `/>`;
        svg += `<circle cx="${X(li)}" cy="${Y(lv)}" r="2.2" fill="currentColor"/>`;
        svg += `<circle class="mark" r="2.6" fill="#f3f4f6" style="display:none"/></svg>`;
        el.innerHTML = svg;
        const scope = el.closest(".week-scope");
        const reading = scope && scope.querySelector(".week-reading");
        const mark = el.querySelector(".mark");
        el.onmousemove = e => {
            const rect = el.getBoundingClientRect();
            const i = Math.round((e.clientX - rect.left - pad) / (w - 2 * pad) * (pts.length - 1));
            const k = Math.max(0, Math.min(pts.length - 1, i));
            if (scope && reading) { scope.classList.add("reading"); reading.textContent = labels[k] || ""; }
            if (pts[k] !== null) { mark.setAttribute("cx", X(k)); mark.setAttribute("cy", Y(pts[k])); mark.style.display = ""; }
            else mark.style.display = "none";
        };
        el.onmouseleave = () => { if (scope) scope.classList.remove("reading"); mark.style.display = "none"; };
    }
}

// ---------------------------------------------------------------- events

function afterRender() {
    drawSparklines();
    const scroll = document.getElementById("scroll");
    if (scroll) {
        scroll.style.maxHeight = "";
        if (maxHeight > 0) {
            const over = document.getElementById("panel").getBoundingClientRect().height - maxHeight;
            if (over > 0) scroll.style.maxHeight = Math.max(80, scroll.scrollHeight - over) + "px";
        }
    }
    requestAnimationFrame(postSize);
}

// Right-click on a waystone mod: its mark backwards.
document.addEventListener("contextmenu", e => {
    const el = e.target.closest("[data-act='cycle_mod']");
    e.preventDefault();
    if (el && S) actions.cycle_mod(parseInt(el.dataset.i, 10), el, true);
});

// The window follows the panel's height, also when it changes on its own
// (fonts arriving, icons loading, a hover preview's text wrapping).
let lastSize = 0;
function postSize() {
    const h = Math.ceil(document.getElementById("panel").getBoundingClientRect().height);
    if (h === lastSize) return;
    lastSize = h;
    post({ type: "size", w: document.body.offsetWidth, h });
}
new ResizeObserver(postSize).observe(document.getElementById("panel"));
if (document.fonts) document.fonts.ready.then(postSize);

document.addEventListener("click", e => {
    const el = e.target.closest("[data-act]");
    if (!el || !S) return;
    const a = actions[el.dataset.act];
    if (a) a(el.dataset.i !== undefined ? parseInt(el.dataset.i, 10) : undefined, el);
});

document.addEventListener("wheel", e => {
    const el = e.target.closest("[data-wheel]");
    if (!el || !S) return;
    e.preventDefault();
    nudge(parseInt(el.dataset.i, 10), parseInt(el.dataset.wheel, 10), e.deltaY < 0 ? 1 : -1);
}, { passive: false });

// Slider: drag the nearest handle.
let drag = null;
document.addEventListener("mousedown", e => {
    const el = e.target.closest("[data-range]");
    if (!el || !S) return;
    const f = S.filters.find(f => f.index === parseInt(el.dataset.range, 10));
    const inner = el.querySelector(".range-inner").getBoundingClientRect();
    const at = x => Math.max(0, Math.min(1, (x - inner.left) / inner.width));
    const valueAt = x => f.lo + at(x) * (f.hi - f.lo);
    const v0 = valueAt(e.clientX);
    const field = f.max !== "" && Math.abs(v0 - parseFloat(f.max)) < Math.abs(v0 - parseFloat(f.min)) ? 1 : 0;
    drag = { f, field, valueAt };
    setFromDrag(e.clientX);
    e.preventDefault();
});
document.addEventListener("mousemove", e => { if (drag) setFromDrag(e.clientX); });
document.addEventListener("mouseup", () => { drag = null; });
function setFromDrag(x) {
    const { f, field, valueAt } = drag;
    let v = valueAt(x);
    if (field === 0 && f.max !== "") v = Math.min(v, parseFloat(f.max));
    if (field === 1) v = Math.max(v, parseFloat(f.min));
    const s = stepText(v, f.step);
    if ((field === 0 ? f.min : f.max) === s) return;
    if (field === 0) f.min = s; else f.max = s;
    f.enabled = true;
    changed();
}

document.addEventListener("mousedown", e => {
    post({ type: "lock" });
    // Dragging a header (the panel's or the settings page's) moves the window;
    // not from its buttons (×, the gear, the tabs).
    if (e.button === 0 && e.target.closest("#head, #settings-head") && !e.target.closest("#close, #gear, .tab"))
        post({ type: "dragstart" });
}, true);
document.addEventListener("mouseenter", () => post({ type: "enter" }));
document.addEventListener("mouseleave", () => post({ type: "leave" }));
setTimeout(() => loadSettings(false), 500);
post({ type: "config_get" });
post({ type: "ready", dpr: window.devicePixelRatio, iw: window.innerWidth });
