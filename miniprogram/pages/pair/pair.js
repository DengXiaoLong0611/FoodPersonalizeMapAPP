const api = require("../../services/api");
const { formatDistance } = require("../../utils/domain");
const call = (op, fields) => api.call("pair", { op, ...fields });
// 伙伴一侧的距离由云端模糊到约 500 米。
const about = (m) => (m === null ? "—" : "约 " + formatDistance(m));
const clock = (ms) => {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
};
const empty = {
  self: null,
  partner: null,
  inviter: null,
  shops: [],
  pick: null,
  photo: "",
  visible: [],
  markers: [],
  points: [],
  mine: "",
  peer: "",
  apart: "",
  session: "",
  bound: false,
};
Page({
  data: {
    ...empty,
    loading: true,
    busy: false,
    code: "",
    invite: "",
    pending: false,
    filter: 0,
    tabs: ["共同地图", "我的店", "伙伴的店", "都想吃", "吃过"],
    latitude: 22.5431,
    longitude: 114.0579,
  },
  onLoad(options) {
    this.setData({ code: options.code || "" });
  },
  onShow() {
    this.active = true;
    this.refresh();
  },
  onHide() {
    this.active = false;
    clearTimeout(this.timer);
    this.version++;
    this.setData({
      ...empty,
      loading: true,
      latitude: 22.5431,
      longitude: 114.0579,
    });
  },
  onUnload() {
    this.active = false;
    clearTimeout(this.timer);
  },
  async onPullDownRefresh() {
    await this.refresh();
    wx.stopPullDownRefresh();
  },
  async refresh() {
    if (!this.active) return;
    clearTimeout(this.timer);
    const version = (this.version = (this.version || 0) + 1);
    const start = Date.now();
    try {
      const r = await call("view");
      if (!this.active || version !== this.version) return;
      if (!r.bound) {
        this.setData({
          ...empty,
          loading: false,
          error: "",
          pending: r.pending,
          filter: 0,
          invite: r.pending ? this.data.invite : "",
        });
        if (r.pending) this.timer = setTimeout(() => this.refresh(), 15000);
        return;
      }
      const stamp = (p) =>
        p ? clock(p.at) + " 更新 · " + clock(p.until) + " 到期" : "未分享";
      const ttl =
        Math.min(
          ...[r.mine, r.peer].filter(Boolean).map((p) => p.until - r.now),
        ) -
        (Date.now() - start);
      if (ttl <= 0) {
        this.setData({ ...empty, loading: true });
        this.timer = setTimeout(() => this.refresh(), 500);
        return;
      }
      const shops = r.shops.map((s) => ({
        ...s,
        a: s.fromMe === null ? "—" : formatDistance(s.fromMe),
        b: about(s.fromPeer),
      }));
      this.setData({
        bound: true,
        self: r.self || null,
        partner: r.partner || null,
        pick: shops.find((s) => s._id === r.pick) || null,
        photo: "",
        session: r.session,
        invite: "",
        code: "",
        loading: false,
        error: "",
        mine: stamp(r.mine),
        peer: stamp(r.peer),
        hasPoint: !!r.mine,
        apart: r.apart === null ? "双方分享后可见" : about(r.apart),
        shops,
      });
      this.render();
      this.timer = setTimeout(
        () => {
          if (ttl <= 60000) this.setData({ ...empty, loading: true });
          this.refresh();
        },
        Math.min(60000, ttl),
      );
    } catch (e) {
      if (this.active && version === this.version)
        this.setData({
          ...empty,
          loading: false,
          error: e.message || "连接失败，请刷新",
        });
    }
  },
  render() {
    const f = this.data.filter;
    const visible = this.data.shops.filter((s) =>
      f === 0
        ? s.shared
        : f === 1
          ? s.own
          : f === 2
            ? !s.own
            : f === 3
              ? s.together
              : s.visited,
    );
    const markers = visible.map((s, i) => ({
      id: i + 1,
      latitude: s.latitude,
      longitude: s.longitude,
      width: 30,
      height: 38,
      iconPath: "/assets/pin.png",
      callout: {
        content: (s.own ? "我 · " : "伙伴 · ") + s.name,
        display: "ALWAYS",
        padding: 6,
        borderRadius: 10,
        color: "#453e37",
        bgColor: s.own ? "#cceaff" : "#ffd6e3",
      },
    }));
    const center = visible[0] || { latitude: 22.5431, longitude: 114.0579 };
    this.setData({
      visible,
      markers,
      points:
        visible.length > 1
          ? visible.map(({ latitude, longitude }) => ({ latitude, longitude }))
          : [],
      latitude: center.latitude,
      longitude: center.longitude,
    });
  },
  tab(e) {
    this.setData({ filter: Number(e.currentTarget.dataset.index) });
    this.render();
  },
  pin(e) {
    const i = e.detail.markerId - 1;
    if (this.data.visible[i])
      wx.pageScrollTo({ selector: "#shop" + i, duration: 240 });
  },
  focus(e) {
    const s = this.data.visible[e.currentTarget.dataset.index];
    this.setData({ points: [], latitude: s.latitude, longitude: s.longitude });
    wx.pageScrollTo({ selector: "#pairmap" });
  },
  async act(op, payload = {}) {
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      const result = await call(op, { session: this.data.session, ...payload });
      if (op === "invite")
        this.setData({ invite: result.code, until: clock(result.until) });
      if (op === "cancel" || op === "accept")
        this.setData({ invite: "", code: "" });
    } catch (e) {
      api.error(e);
    } finally {
      this.setData({ busy: false });
      await this.refresh();
    }
  },
  invite() {
    this.act("invite");
  },
  cancel() {
    this.act("cancel");
  },
  copy() {
    wx.setClipboardData({ data: this.data.invite });
  },
  onShareAppMessage(event) {
    return event.from === "button" && this.data.invite
      ? {
          title: "一起探索好吃的，成为我的伙伴",
          path: "/pages/pair/pair?code=" + this.data.invite,
        }
      : { title: "饭饭小地图", path: "/pages/map/map" };
  },
  input(e) {
    this.setData({ inviter: null, code: e.detail.value.trim() });
  },
  async preview() {
    const code = this.data.code.trim();
    try {
      const { inviter } = await call("preview", { code });
      if (this.active && code === this.data.code.trim())
        this.setData({ inviter });
    } catch (e) {
      api.error(e);
    }
  },
  accept() {
    if (this.data.inviter) this.act("accept", { code: this.data.code.trim() });
  },
  leave() {
    const session = this.data.session;
    wx.showModal({
      title: "解除绑定？",
      content: "将清除双方的心愿、用餐记录及共享缩略图。个人店铺保留。",
      success: (r) => {
        if (r.confirm) this.act("leave", { session });
      },
    });
  },
  share(e) {
    const s = this.data.visible[e.currentTarget.dataset.index];
    const payload = {
      id: s._id,
      enabled: !s.shared,
      session: this.data.session,
    };
    if (s.shared)
      return wx.showModal({
        title: "撤回共享？",
        content: "会清除此店的双方心愿、用餐记录和共享缩略图。",
        success: (r) => {
          if (r.confirm) this.act("share", payload);
        },
      });
    wx.showModal({
      title: "分享「" + s.name + "」？",
      content:
        "伙伴可以看到店名、分类、地址和地图点位，后续修改会同步。这些文字会先经过微信内容安全检查。照片和备注仍私密。",
      success: (r) => {
        if (r.confirm) this.act("share", payload);
      },
    });
  },
  wish(e) {
    const s = this.data.visible[e.currentTarget.dataset.index];
    this.act("wish", { id: s._id, enabled: !s.wish });
  },
  meal(e) {
    const {
      _id: id,
      name,
      visit,
    } = this.data.visible[e.currentTarget.dataset.index];
    const session = this.data.session;
    wx.navigateTo({
      url: "/pages/meal/meal",
      success: (r) => r.eventChannel.emit("meal", { id, name, session, visit }),
    });
  },
  async showPhoto(e) {
    const { index, owner } = e.currentTarget.dataset;
    const id = this.data.visible[index]._id;
    const session = this.data.session;
    const version = this.version;
    try {
      const r = await call("photo", { session, id, own: owner === "me" });
      if (this.active && version === this.version)
        this.setData({ photo: "data:image/jpeg;base64," + r.photo });
    } catch (e) {
      api.error(e);
    }
  },
  closePhoto() {
    this.setData({ photo: "" });
  },
  stop() {
    this.act("point", { point: null });
  },
  select(e) {
    const session = this.data.session;
    const method = e.currentTarget.dataset.method;
    const success = ({ latitude, longitude }) =>
      wx.showModal({
        title: "用这个出发点计算距离？",
        content:
          "云端使用一次选定的位置计算双人和共享店铺距离。伙伴只看到约 500 米精度的距离和时间，仍可能据此推测你在哪一片。1 小时有效，可随时停止。",
        success: (r) => {
          if (r.confirm)
            this.act("point", { session, point: { latitude, longitude } });
        },
      });
    const fail = (e) => {
      if (!/cancel/.test(e.errMsg || ""))
        api.error(new Error("定位不可用，请手动选点"));
    };
    if (method === "gps") wx.getLocation({ type: "gcj02", success, fail });
    else
      wx.navigateTo({
        url: "/pages/origin/origin",
        events: { selected: success },
      });
  },
});
