"use strict";
/*
 * ☰メニュー復活（自分専用・スマホ用）
 *
 * Obsidian 1.16 の新しいバーには ☰（リボンのメニュー）が無いので、コマンドとして足す。
 * - 最初の1回だけ、バーの「検索」を ☰ に入れ替える。そのあとは本人の並びに従う
 * - ☰ の中身（出す・隠す・順番・コマンドを足す）と、バーのボタンは設定画面で選ぶ
 * - 新しいバーのボタンは Obsidian の「インターフェース → ナビゲーション」と同じ設定を書き換える
 * - 前の形のバーは、隠すボタンの印を body に付けて styles.css で隠す
 * - 浮く ☰ ボタンも出せる。引っぱると好きな所へ動き、場所を覚える
 * - メニューの出る場所は「☰ の上」か、枠を引っぱって決めた「固定した場所」
 */
const { Plugin, PluginSettingTab, FuzzySuggestModal, Setting, Menu, Notice, setIcon } = require("obsidian");

const KEY = "mobileNavbarCommands";
const SEARCH = "switcher:open";
const CMD = "cmd:"; // 自分で足したコマンドの印
/** 前の形のバーのボタン（styles.css の印と同じ名前） */
const OLD_BAR = [["back", "戻る", "chevron-left"], ["forward", "進む", "chevron-right"], ["quick-switcher", "検索", "search"], ["new-tab", "新しいタブ", "plus"], ["tabs", "タブ一覧", "copy"], ["menu", "☰ メニュー", "menu"]];
const DEFAULTS = { placed: false, menu: [], hide: ["quick-switcher"], float: true, x: 1, y: 0.6, size: 52, alpha: 100, side: "near", menuX: 0.5, menuBottom: 90 };
const SIDES = { near: "☰ の上", fixed: "固定した場所" };
const MENU_W = 240; // メニューのおおよその幅
const menuHeight = (count) => count * 48 + 16; // Android が描くメニューは測れないので、おおよその高さ
const EDGE = 8; // 浮くボタンと画面の端のすき間
const clamp = (v, min, max) => Math.min(Math.max(v, min), Math.max(min, max));

/** コマンドを1つ選ぶ画面 */
class CommandModal extends FuzzySuggestModal {
  constructor(app, skip, onPick) {
    super(app);
    Object.assign(this, { skip, onPick });
    this.setPlaceholder("足すコマンドを選ぶ（文字で探せます）");
  }
  getItems() {
    return Object.values(this.app.commands.commands).filter((c) => !this.skip.includes(c.id));
  }
  getItemText(command) {
    return command.name;
  }
  onChooseItem(command) {
    this.onPick(command.id);
  }
}

/** 浮く ☰ ボタン。場所は「動ける範囲の中の割合」で持つので、画面の向きが変わってもはみ出さない */
class FloatButton {
  constructor(plugin) {
    this.plugin = plugin;
    this.typing = false;
    const el = (this.el = document.body.createEl("button", { cls: "menu-return-float", attr: { type: "button", "aria-label": "☰ メニュー", "data-ignore-swipe": "true" } }));
    setIcon(el, "lucide-menu");
    el.style.setProperty("touch-action", "none", "important"); // 引っぱる動きを、スクロールに取られないように
    let from = null;
    let moved = false;
    el.addEventListener("pointerdown", (e) => {
      if (from || !e.isPrimary) return;
      const box = el.getBoundingClientRect();
      from = { id: e.pointerId, x: e.clientX, y: e.clientY, left: box.left, top: box.top };
      moved = false;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (!from || e.pointerId !== from.id) return;
      const dx = e.clientX - from.x;
      const dy = e.clientY - from.y;
      if (!moved && Math.hypot(dx, dy) < 8) return; // 押しただけの小さなぶれ
      moved = true;
      el.addClass("is-moving");
      const a = this.area();
      const { data } = plugin;
      data.x = a.w ? (clamp(from.left + dx, a.left, a.left + a.w) - a.left) / a.w : 0;
      data.y = a.h ? (clamp(from.top + dy, a.top, a.top + a.h) - a.top) / a.h : 0;
      this.place();
    });
    const end = (e) => {
      if (!from || e.pointerId !== from.id) return;
      from = null;
      el.removeClass("is-moving");
      if (moved) plugin.save({});
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      if (moved) return void (moved = false); // 動かした直後は開かない
      plugin.toggleMenu(el.getBoundingClientRect(), true);
    });
  }

  /** 左上の角が動ける範囲。新しいバーは画面の上に重なって描かれ、下に入ると押せないので避ける */
  area() {
    const css = getComputedStyle(this.el);
    const inset = (side) => parseFloat(css.getPropertyValue(`padding-${side}`)) || 0; // styles.css で安全な余白を入れてある
    const { size } = this.plugin.data;
    const native = this.plugin.isNewBar();
    const top = inset("top") + (native ? 56 : EDGE);
    const bottom = inset("bottom") + (native ? 84 : EDGE);
    const left = inset("left") + EDGE;
    return { left, top, w: Math.max(0, window.innerWidth - left - inset("right") - EDGE - size), h: Math.max(0, window.innerHeight - top - bottom - size) };
  }

  place() {
    const { data } = this.plugin;
    const { el } = this;
    el.toggleClass("is-off", !data.float || this.typing);
    const a = this.area();
    el.style.setProperty("--menu-return-size", `${data.size}px`);
    el.style.opacity = String(data.alpha / 100);
    el.style.left = `${a.left + a.w * clamp(data.x, 0, 1)}px`;
    el.style.top = `${a.top + a.h * clamp(data.y, 0, 1)}px`;
  }
}

/** 引っぱった直後は、指を離しても click が来ないことがある。来なければ、離した所で押したことにする */
function onTap(el, run) {
  let timer = 0;
  el.addEventListener("pointerup", (e) => {
    const box = el.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = 0; run(); }, 100);
  });
  el.addEventListener("click", () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = 0;
    run();
  });
}

/** メニューの出る場所を決める画面。枠を引っぱって置き、「ここに固定」で覚える */
class Placer {
  constructor(plugin) {
    this.plugin = plugin;
    const items = plugin.entries().filter((x) => x.on);
    this.height = menuHeight(Math.max(items.length, 1));
    const { x, bottom } = plugin.currentPlace(this.height);
    Object.assign(this, { x, bottom });
    const el = (this.el = document.body.createDiv({ cls: "menu-return-placer", attr: { "data-ignore-swipe": "true" } }));
    el.style.setProperty("touch-action", "none", "important");
    const frame = (this.frame = el.createDiv({ cls: "menu-return-frame" }));
    frame.style.setProperty("touch-action", "none", "important");
    for (const { title, icon } of items) {
      const row = frame.createDiv({ cls: "menu-return-frame-item" });
      setIcon(row.createSpan({ cls: "menu-return-icon" }), icon);
      row.createSpan({ text: title });
    }
    const panel = (this.panel = el.createDiv({ cls: "menu-return-panel" }));
    panel.createDiv({ text: "枠を指で引っぱって、メニューを出したい所に置いてください" });
    const buttons = panel.createDiv({ cls: "menu-return-panel-buttons" });
    onTap(buttons.createEl("button", { text: "やめる" }), () => plugin.stopPlacing());
    onTap(buttons.createEl("button", { text: "ためす" }), () => plugin.toggleMenu(null, true));
    onTap(buttons.createEl("button", { text: "ここに固定", cls: "mod-cta" }), async () => {
      plugin.stopPlacing();
      await plugin.save({ side: "fixed", menuX: this.x, menuBottom: this.bottom });
      new Notice("メニューの場所を固定しました");
    });

    let from = null;
    frame.addEventListener("pointerdown", (e) => {
      if (from || !e.isPrimary) return;
      const box = frame.getBoundingClientRect();
      from = { id: e.pointerId, dx: e.clientX - box.left, dy: e.clientY - box.bottom };
      frame.setPointerCapture(e.pointerId);
      frame.addClass("is-moving");
    });
    frame.addEventListener("pointermove", (e) => {
      if (!from || e.pointerId !== from.id) return;
      this.x = clamp((e.clientX - from.dx - EDGE) / Math.max(1, window.innerWidth - MENU_W - EDGE * 2), 0, 1);
      this.bottom = window.innerHeight - (e.clientY - from.dy);
      this.place();
    });
    const end = (e) => {
      if (!from || e.pointerId !== from.id) return;
      from = null;
      frame.removeClass("is-moving");
      this.place();
    };
    frame.addEventListener("pointerup", end);
    frame.addEventListener("pointercancel", end);
    this.place();
  }

  place() {
    const H = window.innerHeight;
    this.bottom = clamp(this.bottom, EDGE, H - this.height - EDGE);
    const { style } = this.frame;
    style.width = `${MENU_W}px`;
    style.height = `${this.height}px`;
    style.left = `${EDGE + this.x * (window.innerWidth - MENU_W - EDGE * 2)}px`;
    style.top = `${H - this.bottom - this.height}px`;
    // 説明とボタンは、枠と反対側に出す（引っぱっている間は動かさない）
    if (!this.frame.hasClass("is-moving")) this.panel.toggleClass("is-low", this.bottom + this.height / 2 > H / 2);
  }
}

class MenuReturnTab extends PluginSettingTab {
  constructor(plugin) {
    super(plugin.app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl, plugin } = this;
    const top = containerEl.scrollTop;
    containerEl.empty();
    containerEl.addClass("menu-return-tab");

    const { data } = plugin;
    new Setting(containerEl).setName("プラグインの ☰ ボタン（浮くボタン）").setHeading();
    new Setting(containerEl).setName("ボタンを出す").setDesc("OFF にすると消えます。出ている時は、指で引っぱって動かせます").addToggle((t) => t.setValue(data.float).onChange((float) => plugin.save({ float })));
    new Setting(containerEl).setName("大きさ").addSlider((s) => s.setLimits(36, 80, 4).setValue(data.size).onChange((size) => plugin.save({ size })));
    new Setting(containerEl).setName("濃さ").setDesc("左へ動かすほど、うしろが透けます").addSlider((s) => s.setLimits(20, 100, 10).setValue(data.alpha).onChange((alpha) => plugin.save({ alpha })));

    new Setting(containerEl).setName("メニューの出る場所").setHeading();
    new Setting(containerEl).setName("場所を決める").setDesc("枠が出ます。指で好きな所へ動かして、固定できます").addButton((b) => b.setButtonText("決める").setCta().onClick(() => plugin.startPlacing()));
    new Setting(containerEl).setName("使う場所").setDesc("「☰ の上」は、押したボタンのすぐ上です").addDropdown((d) => d.addOptions(SIDES).setValue(data.side).onChange((side) => plugin.save({ side })));

    new Setting(containerEl).setName("☰ を押した時に出すもの").setHeading();
    const entries = plugin.entries();
    const save = (list) => this.save({ menu: list.map(({ id, on }) => ({ id, on })) });
    entries.forEach((entry, i) => {
      const row = this.row(entry, entries, i, save);
      if (entry.id.startsWith(CMD)) row.addExtraButton((b) => b.setIcon("x").setTooltip("外す").onClick(() => save(entries.filter((x) => x !== entry))));
      else row.addToggle((t) => t.setValue(entry.on).onChange((on) => { entry.on = on; save(entries); }));
    });
    this.addButton("＋ コマンドを足す", entries.filter((x) => x.id.startsWith(CMD)).map((x) => x.id.slice(CMD.length)).concat(plugin.mine), (id) => save([...entries, { id: CMD + id, on: true }]));

    const bar = new Setting(containerEl).setName("下のバーのボタン").setHeading();
    if (plugin.isNewBar()) this.newBar(bar);
    else this.oldBar(bar);

    new Setting(containerEl).setName("最初の形に戻す").setDesc("☰ の中身・場所・浮くボタン・バーのボタンを全部戻します").addButton((b) =>
      b.setButtonText("戻す").onClick(async () => {
        await plugin.save({ ...DEFAULTS });
        await plugin.putButton(true);
        this.display();
      })
    );
    containerEl.createDiv({ cls: "menu-return-version", text: `☰メニュー復活 ${plugin.manifest.version}` });
    containerEl.scrollTop = top;
  }

  async save(change) {
    await this.plugin.save(change);
    this.display();
  }

  /** 印・名前・上へ・下へ */
  row(entry, list, i, save) {
    const row = new Setting(this.containerEl).setName(entry.title);
    row.settingEl.addClass("menu-return-row");
    const icon = createSpan({ cls: "menu-return-icon" });
    setIcon(icon, entry.icon);
    row.nameEl.prepend(icon);
    const move = (to) => { const next = [...list]; next.splice(to, 0, ...next.splice(i, 1)); save(next); };
    row.addExtraButton((b) => b.setIcon("chevron-up").setTooltip("上へ").setDisabled(i === 0).onClick(() => move(i - 1)));
    row.addExtraButton((b) => b.setIcon("chevron-down").setTooltip("下へ").setDisabled(i === list.length - 1).onClick(() => move(i + 1)));
    return row;
  }

  addButton(text, skip, onPick) {
    new Setting(this.containerEl).setClass("menu-return-add").addButton((b) => b.setButtonText(text).onClick(() => new CommandModal(this.app, skip, onPick).open()));
  }

  /** 新しいバー: Obsidian の設定をそのまま書き換える */
  newBar(head) {
    const { plugin } = this;
    head.setDesc("上にあるものほど先に並びます。入りきらないボタンは「•••」に入ります");
    const ids = plugin.app.vault.getConfig(KEY);
    const list = ids.map((id) => ({ id, ...plugin.command(id) })).filter((x) => x.title);
    const save = (next) => { plugin.app.vault.setConfig(KEY, next.map((x) => x.id)); this.display(); };
    list.forEach((entry, i) =>
      this.row(entry, list, i, save).addExtraButton((b) => b.setIcon("x").setTooltip("外す").onClick(() => save(list.filter((x) => x !== entry))))
    );
    this.addButton("＋ ボタンを足す", ids, (id) => save([...list, { id }]));
  }

  /** 前の形のバー: 出す・隠すだけ（順番は Obsidian が決めている） */
  oldBar(head) {
    const { plugin, containerEl } = this;
    head.setDesc("OFF にしたボタンは隠れます");
    for (const [id, title, name] of OLD_BAR) {
      const row = new Setting(containerEl).setName(title).addToggle((t) =>
        t.setValue(!plugin.data.hide.includes(id)).onChange((on) => plugin.save({ hide: on ? plugin.data.hide.filter((x) => x !== id) : [...plugin.data.hide, id] }))
      );
      row.settingEl.addClass("menu-return-row");
      const icon = createSpan({ cls: "menu-return-icon" });
      setIcon(icon, name);
      row.nameEl.prepend(icon);
    }
  }
}

module.exports = class MenuReturnPlugin extends Plugin {
  async onload() {
    const saved = (await this.loadData()) || {};
    this.data = { ...DEFAULTS, ...saved };
    if (!Array.isArray(this.data.menu)) this.data.menu = [];
    if (!Array.isArray(this.data.hide)) this.data.hide = DEFAULTS.hide;
    for (const key of ["x", "y", "size", "alpha", "menuX", "menuBottom"]) if (typeof this.data[key] !== "number" || !isFinite(this.data[key])) this.data[key] = DEFAULTS[key];
    if (!SIDES[this.data.side]) this.data.side = DEFAULTS.side;
    this.placer = null; // 場所を決めている間の画面
    this.menu = null; // いま開いているメニュー
    this.closedAt = 0; // 最後に閉じた時刻（項目を選んで閉じた時は 0）
    this.downOpen = false; // 指を置いた時に、メニューが開いていたか
    this.mine = `${this.manifest.id}:open`;
    this.float = new FloatButton(this);
    this.paint();
    this.registerDomEvent(window, "resize", () => { this.float.place(); if (this.placer) this.placer.place(); });
    // 文字を打っている間は、じゃまにならないように隠す
    for (const [type, typing] of [["keyboardWillShow", true], ["keyboardWillHide", false], ["keyboardDidHide", false]])
      this.registerDomEvent(window, type, () => { this.float.typing = typing; this.float.place(); });
    this.addSettingTab(new MenuReturnTab(this));
    this.addCommand({ id: "open", name: "☰ メニュー", icon: "lucide-menu", callback: () => this.toggleMenu(this.isNewBar() ? this.barRect() : null) });
    this.addCommand({ id: "float", name: "浮く ☰ ボタンを出す・消す", icon: "lucide-menu", callback: () => this.save({ float: !this.data.float }) });
    this.addCommand({ id: "place", name: "メニューの出る場所を決める", icon: "lucide-move", callback: () => this.startPlacing() });
    this.registerDomEvent(document, "pointerdown", () => { this.downOpen = !!this.menu; }, { capture: true });
    this.app.workspace.onLayoutReady(() => this.float.place());
    this.app.workspace.onLayoutReady(() => this.putButton().catch((e) => console.error("[メニュー復活]", e)));

    // 前の形のバーの ☰ も、選んだ中身で開く
    for (const type of ["click", "contextmenu"])
      this.registerDomEvent(document, type, (e) => {
        if (!(e.target instanceof Element) || !e.target.closest(".mobile-navbar-action-menu")) return;
        // Obsidian の「リボンアイテムへのクイックアクセス」を使っている時、軽く押した方はそのまま
        if (type === "click" && this.config("mobileQuickRibbonItem")) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.toggleMenu(e.target.closest(".mobile-navbar-action-menu").getBoundingClientRect(), true);
      }, { capture: true });
  }

  onunload() {
    if (this.menu) this.menu.hide();
    this.stopPlacing();
    this.float.el.remove();
    OLD_BAR.forEach(([id]) => document.body.classList.remove(`menu-return-hide-${id}`));
  }

  config(key) {
    const { vault } = this.app;
    return typeof vault.getConfig === "function" ? vault.getConfig(key) : undefined;
  }

  async save(change) {
    Object.assign(this.data, change);
    this.paint();
    await this.saveData(this.data);
  }

  paint() {
    OLD_BAR.forEach(([id]) => document.body.classList.toggle(`menu-return-hide-${id}`, this.data.hide.includes(id)));
    this.float.place();
  }

  isNewBar() {
    return Array.isArray(this.config(KEY)) && typeof this.app.hasNativeNavbar === "function" && this.app.hasNativeNavbar();
  }

  command(id) {
    const c = this.app.commands.commands[id];
    return c ? { title: id === this.mine ? "☰ メニュー" : c.name, icon: c.icon || "terminal", run: () => this.app.commands.executeCommandById(id) } : {};
  }

  /** ☰ の中身。決めた順番のあとに、新しく増えたリボンの項目を足す。無くなったものは出さない */
  entries() {
    const ribbon = this.app.workspace.leftRibbon;
    const items = ((ribbon && ribbon.items) || []).filter((i) => i && i.id && typeof i.callback === "function");
    const out = [];
    for (const { id, on } of this.data.menu) {
      const item = items.find((i) => i.id === id);
      const found = id.startsWith(CMD) ? this.command(id.slice(CMD.length)) : item && { title: item.title, icon: item.icon, run: (e) => item.callback(e) };
      if (found && found.title) out.push({ id, on, ...found });
    }
    for (const i of items) if (!this.data.menu.some((m) => m.id === i.id)) out.push({ id: i.id, on: !i.hidden, title: i.title, icon: i.icon, run: (e) => i.callback(e) });
    return out;
  }

  /** 押すたびに、開く・閉じる。rect は押したボタンの場所、touched は画面の中のボタンを指で押した時 */
  toggleMenu(rect, touched = false) {
    // 外を押すと Obsidian が先に閉じる。同じ1回で開き直さないように、画面の中のボタンは「指を置いた時」に、
    // Android が描くバーは指を置いた時が分からないので「たった今閉じたか」で見る
    const open = !!this.menu || (touched ? this.downOpen : Date.now() - this.closedAt < 400);
    this.downOpen = false;
    if (this.menu) this.menu.hide();
    this.closedAt = 0;
    if (open) return;
    const list = this.entries().filter((x) => x.on);
    if (!list.length) return void new Notice("☰ に出すものがありません。設定の「☰メニュー復活」で選べます");
    const menu = new Menu();
    let picked = false;
    for (const x of list) menu.addItem((m) => m.setTitle(x.title).setIcon(x.icon).onClick((e) => { if (this.placer) return; picked = true; x.run(e); }));
    // onHide は閉じる動きが終わってから呼ばれて遅いので、閉じ始めた時に印を付ける
    const hide = menu.hide;
    menu.hide = (...args) => {
      if (this.menu === menu) {
        this.menu = null;
        this.closedAt = picked ? 0 : Date.now();
      }
      return hide.apply(menu, args);
    };
    const at = this.menuPosition(rect, list.length);
    menu.showAtPosition(at);
    // 画面の中に描かれた時は本当の高さが分かるので、ボタンのすぐ上にぴったり付ける
    if (at.above && menu.dom.isConnected && !menu.dom.hasClass("mod-sheet")) menu.dom.style.top = `${Math.max(EDGE, at.above - menu.dom.offsetHeight)}px`;
    this.menu = menu;
  }

  startPlacing() {
    this.stopPlacing();
    if (this.menu) this.menu.hide();
    this.app.setting.close();
    this.placer = new Placer(this);
  }

  stopPlacing() {
    if (!this.placer) return;
    if (this.menu) this.menu.hide();
    this.placer.el.remove();
    this.placer = null;
  }

  /** 枠を最初に置く所。固定してあればそこ、まだなら今メニューが出る所 */
  currentPlace(height) {
    const { data } = this;
    if (data.side === "fixed") return { x: data.menuX, bottom: data.menuBottom };
    const old = document.querySelector(".mobile-navbar-action-menu");
    const rect = this.isNewBar() ? this.barRect() : old && old.isShown() ? old.getBoundingClientRect() : data.float ? this.float.el.getBoundingClientRect() : null;
    const at = this.menuPosition(rect, (height - 16) / 48);
    const left = at.left ? at.x + at.width - MENU_W : at.x;
    return { x: clamp((left - EDGE) / Math.max(1, window.innerWidth - MENU_W - EDGE * 2), 0, 1), bottom: window.innerHeight - at.y - height };
  }

  /** メニューの場所。固定してあればそこ。なければ押したボタンの上で、左半分のボタンからは右へ、右半分からは左へ広げる */
  menuPosition(rect, count) {
    const { innerWidth: W, innerHeight: H } = window;
    const height = menuHeight(count);
    const { data, placer } = this;
    const fixed = placer || (data.side === "fixed" && { x: data.menuX, bottom: data.menuBottom });
    if (fixed) {
      // 項目の数が変わっても、下の端はそのまま。右寄りなら右の端をそろえる
      const above = H - clamp(fixed.bottom, EDGE, H - height - EDGE);
      const at = { x: EDGE + clamp(fixed.x, 0, 1) * (W - MENU_W - EDGE * 2), y: above - height, width: MENU_W, overlap: true, above };
      if (fixed.x > 0.5) at.left = true;
      return at;
    }
    if (!rect) return { x: Math.max(EDGE, W / 2 - MENU_W / 2), y: Math.max(EDGE, H - 90 - height) };
    const at = { x: rect.left, width: rect.width, overlap: true };
    if (rect.left + rect.width / 2 > W / 2) at.left = true;
    const above = rect.top - EDGE;
    const safeTop = parseFloat(getComputedStyle(this.float.el).paddingTop) || 0;
    const below = rect.top + rect.height + EDGE;
    if (above - height >= safeTop || below + height > H) {
      at.above = above;
      at.y = Math.max(safeTop + EDGE, above - height);
    } else at.y = below;
    return at;
  }

  /** 新しいバーの ☰ の場所。バーは Android が描くので、ボタンの数と順番から割り出す（48 はボタン、余白 8、＋ は 8 + 56） */
  barRect() {
    const W = window.innerWidth;
    const top = window.innerHeight - (parseFloat(getComputedStyle(this.float.el).paddingBottom) || 0) - 80;
    const rect = (left) => ({ left, top, width: 48, height: 48 });
    let ids = [];
    try {
      const { toolbar } = JSON.parse(this.app.nativeChrome.lastMessage);
      ids = toolbar.buttons.map((b) => b.id);
    } catch (e) { /* 中身の形が変わったら、設定の並びで数える */ }
    let at = ids.findIndex((id) => id.endsWith(`:${this.mine}`));
    if (at < 0) {
      ids = this.config(KEY) || [];
      at = ids.indexOf(this.mine);
    }
    if (at < 0) return null;
    const start = (W - (ids.length * 48 + 16 + 64)) / 2 + 8;
    return rect(clamp(start + at * 48, EDGE, W - 56));
  }

  /** 新しいバーの「検索」を ☰ に入れ替える。1回だけ（reset の時は、最初の並びからやり直す） */
  async putButton(reset = false) {
    if (reset && Array.isArray(this.config(KEY))) this.app.vault.setConfig(KEY, undefined);
    const now = this.config(KEY);
    if (!Array.isArray(now) || this.data.placed) return; // 1.15 までは、この設定が無い
    if (!now.includes(this.mine)) this.app.vault.setConfig(KEY, now.includes(SEARCH) ? now.map((id) => (id === SEARCH ? this.mine : id)) : [...now, this.mine]);
    await this.save({ placed: true });
  }
};
