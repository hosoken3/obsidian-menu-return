"use strict";
/*
 * ☰メニュー復活（自分専用・スマホ用）
 *
 * Obsidian 1.16 の新しいバーには ☰（リボンのメニュー）が無いので、コマンドとして足す。
 * - 最初の1回だけ、バーの「検索」を ☰ に入れ替える。そのあとは本人の並びに従う
 * - ☰ の中身（出す・隠す・順番・コマンドを足す）と、バーのボタンは設定画面で選ぶ
 * - 新しいバーのボタンは Obsidian の「インターフェース → ナビゲーション」と同じ設定を書き換える
 * - 前の形のバーは、隠すボタンの印を body に付けて styles.css で隠す
 */
const { Plugin, PluginSettingTab, FuzzySuggestModal, Setting, Menu, Notice, setIcon } = require("obsidian");

const KEY = "mobileNavbarCommands";
const SEARCH = "switcher:open";
const CMD = "cmd:"; // 自分で足したコマンドの印
/** 前の形のバーのボタン（styles.css の印と同じ名前） */
const OLD_BAR = [["back", "戻る", "chevron-left"], ["forward", "進む", "chevron-right"], ["quick-switcher", "検索", "search"], ["new-tab", "新しいタブ", "plus"], ["tabs", "タブ一覧", "copy"], ["menu", "☰ メニュー", "menu"]];
const DEFAULTS = { placed: false, menu: [], hide: ["quick-switcher"] };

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

    new Setting(containerEl).setName("最初の形に戻す").setDesc("☰ の中身と、バーのボタンの両方を戻します").addButton((b) =>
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
    this.mine = `${this.manifest.id}:open`;
    this.paint();
    this.addSettingTab(new MenuReturnTab(this));
    this.addCommand({ id: "open", name: "☰ メニュー", icon: "lucide-menu", callback: () => this.openMenu() });
    this.app.workspace.onLayoutReady(() => this.putButton().catch((e) => console.error("[メニュー復活]", e)));

    // 前の形のバーの ☰ も、選んだ中身で開く
    for (const type of ["click", "contextmenu"])
      this.registerDomEvent(document, type, (e) => {
        if (!(e.target instanceof Element) || !e.target.closest(".mobile-navbar-action-menu")) return;
        // Obsidian の「リボンアイテムへのクイックアクセス」を使っている時、軽く押した方はそのまま
        if (type === "click" && this.config("mobileQuickRibbonItem")) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.openMenu();
      }, { capture: true });
  }

  onunload() {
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

  openMenu() {
    const list = this.entries().filter((x) => x.on);
    if (!list.length) return void new Notice("☰ に出すものがありません。設定の「☰メニュー復活」で選べます");
    const menu = new Menu();
    for (const x of list) menu.addItem((m) => m.setTitle(x.title).setIcon(x.icon).onClick((e) => x.run(e)));
    menu.showAtPosition({ x: window.innerWidth / 2, y: window.innerHeight - 90 });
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
