const { distance, formatDistance } = require("../../domain");
const key = "fanfan-places-v1";
const empty = () => ({ name: "", dish: "", note: "", address: "", stars: 3 });
Page({
  data: {
    rows: [],
    shown: [],
    draft: empty(),
    editing: false,
    query: "",
    origin: null,
  },
  onLoad() {
    this.setData({
      hasMap: !tt.canIUse || tt.canIUse("map"),
      rows: tt.getStorageSync(key) || [],
    });
    this.filter();
  },
  notify(title) {
    tt.showToast({ title, icon: "none" });
  },
  filter() {
    const { rows, query, origin } = this.data;
    const shown = rows
      .filter((r) =>
        [r.name, r.dish, r.note, r.address]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )
      .map((r) => {
        const meters = distance(origin, r);
        return {
          ...r,
          meters,
          label: meters === null ? "" : formatDistance(meters),
        };
      });
    if (origin)
      shown.sort(
        (a, b) =>
          (a.meters === null ? Infinity : a.meters) -
          (b.meters === null ? Infinity : b.meters),
      );
    const markers = shown
      .filter((r) => Number.isFinite(r.latitude))
      .map((r, i) => ({
        id: i + 1,
        latitude: r.latitude,
        longitude: r.longitude,
        title: r.name,
        iconPath: "/pin.png",
        width: 32,
        height: 38,
      }));
    const center = origin ||
      markers[0] || { latitude: 22.5431, longitude: 114.0579 };
    this.setData({ shown, markers, center });
  },
  marker(e) {
    const id = Number(e.markerId || e.detail?.markerId);
    const r = this.data.shown.filter((x) => Number.isFinite(x.latitude))[
      id - 1
    ];
    if (r) this.open({ currentTarget: { dataset: { id: r.id } } });
  },
  search(e) {
    this.setData({ query: e.detail.value });
    this.filter();
  },
  edit(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({
      draft: { ...(this.data.rows.find((r) => r.id === id) || empty()) },
      editing: true,
    });
  },
  cancel() {
    this.setData({ editing: false });
  },
  input(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ draft: { ...this.data.draft, [field]: e.detail.value } });
  },
  star(e) {
    this.setData({ "draft.stars": Number(e.currentTarget.dataset.n) });
  },
  choose() {
    if (!tt.chooseLocation) return this.notify("可手动填写地址");
    tt.chooseLocation({
      success: (p) => {
        if (!Number.isFinite(p.latitude) || !Number.isFinite(p.longitude))
          return this.notify("位置不可用");
        this.setData({
          draft: {
            ...this.data.draft,
            latitude: p.latitude,
            longitude: p.longitude,
            address: p.address || p.name || "",
            name: this.data.draft.name || p.name || "",
            coordinateSystem: "gcj02",
          },
        });
      },
      fail: () => this.notify("未选位置，可手填地址"),
    });
  },
  locate() {
    if (!tt.getLocation) return this.notify("当前端不支持定位");
    tt.getLocation({
      type: "gcj02",
      success: (p) => {
        this.setData({
          origin: { latitude: p.latitude, longitude: p.longitude },
        });
        this.filter();
      },
      fail: () => this.notify("未授权，仍可记店"),
    });
  },
  open(e) {
    const r = this.data.rows.find((r) => r.id === e.currentTarget.dataset.id);
    if (tt.openLocation && Number.isFinite(r.latitude))
      tt.openLocation({
        latitude: r.latitude,
        longitude: r.longitude,
        name: r.name,
        address: r.address,
        scale: 16,
        fail: () => this.notify("无法打开地图"),
      });
    else this.notify("编辑店铺可补充地图位置");
  },
  commit(rows) {
    try {
      tt.setStorageSync(key, rows);
    } catch (e) {
      this.notify("本机存储不足");
      return;
    }
    this.setData({ rows, editing: false, query: "" });
    this.filter();
  },
  save() {
    const r = { ...this.data.draft, name: this.data.draft.name.trim() };
    if (!r.name) return this.notify("请填写店名");
    if (!r.id) r.id = Date.now().toString(36);
    this.commit([r, ...this.data.rows.filter((x) => x.id !== r.id)]);
  },
  remove() {
    const id = this.data.draft.id;
    tt.showModal({
      title: "删除这家店？",
      content: "本机记录删除后无法恢复",
      success: (r) => {
        if (r.confirm) this.commit(this.data.rows.filter((x) => x.id !== id));
      },
    });
  },
});
