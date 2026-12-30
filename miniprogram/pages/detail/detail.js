const api = require("../../services/api");
const d = require("../../utils/domain");
Page({
  data: {
    record: null,
    loading: true,
    error: "",
    mode: "walking",
    modes: [
      { id: "walking", label: "🚶 步行" },
      { id: "bicycling", label: "🚲 骑行" },
      { id: "driving", label: "🚗 驾车" },
      { id: "transit", label: "🚌 公交" },
    ],
    route: null,
    routeError: "",
    routing: false,
    distanceLabel: "待定位",
    location: null,
    fromHome: false,
  },
  onLoad(options) {
    this.id = options.id;
  },
  onShow() {
    this.active = true;
    this.load();
    this.clock = setInterval(() => {
      if (this.data.route)
        this.setData({ "route.arrival": d.arrival(this.data.route.duration) });
      // 只有驾车受实时路况影响，其他方式不必反复查询。
      if (
        this.data.mode === "driving" &&
        Date.now() - (this.lastRouteAt || 0) > 120000
      )
        this.queryRoute();
    }, 30000);
  },
  onHide() {
    this.active = false;
    clearInterval(this.clock);
  },
  onUnload() {
    this.active = false;
    clearInterval(this.clock);
  },
  async load() {
    this.setData({ loading: true, error: "" });
    const before = this.data.record;
    try {
      const record = await api.call("get", { id: this.id });
      this.setData({
        record,
        likeLevel: d.likeLevel(record),
        character: api.character(),
      });
      this.resumeRoute(before, record);
    } catch (error) {
      this.setData({ error: error.message });
    } finally {
      this.setData({ loading: false });
    }
  },
  // 沿用地图页的出发点；从编辑页回来时，仅在店址变了或还没有结果时重查。
  resumeRoute(before, record) {
    const home = getApp().globalData.origin;
    const location = this.data.location || home;
    if (!location || !this.active) return;
    const moved =
      before &&
      (before.latitude !== record.latitude ||
        before.longitude !== record.longitude);
    if (this.data.location && this.data.route && !moved) return;
    if (!this.data.location) this.setData({ fromHome: true });
    this.updatePosition(location);
    this.queryRoute();
  },
  locate() {
    wx.getLocation({
      type: "gcj02",
      success: (p) => {
        if (!this.active) return;
        this.setData({ fromHome: false });
        this.updatePosition(p);
        this.queryRoute();
      },
      fail: () =>
        this.setData({
          routeError: "允许定位后可查看距离与交通路线，点击重新定位可重试",
        }),
    });
  },
  updatePosition(location) {
    this.setData({
      location,
      distanceLabel: d.formatDistance(d.distance(location, this.data.record)),
    });
  },
  mode(e) {
    this.setData({ mode: e.currentTarget.dataset.id, route: null });
    this.queryRoute();
  },
  async queryRoute() {
    if (!this.data.location) return;
    const sequence = (this.sequence || 0) + 1;
    this.sequence = sequence;
    this.lastRouteAt = Date.now();
    this.routeOrigin = this.data.location;
    this.setData({ routing: true, routeError: "", route: null });
    try {
      const route = await api.call("route", {
        id: this.id,
        mode: this.data.mode,
        from: {
          latitude: this.data.location.latitude,
          longitude: this.data.location.longitude,
        },
      });
      if (sequence !== this.sequence || !this.active) return;
      this.setData({
        route: {
          ...route,
          distanceLabel: d.formatDistance(route.distance),
          minutes: Math.max(1, Math.ceil(route.duration / 60)),
          arrival: d.arrival(route.duration),
        },
      });
    } catch (error) {
      if (sequence === this.sequence)
        this.setData({ routeError: error.message });
    } finally {
      if (sequence === this.sequence) this.setData({ routing: false });
    }
  },
  navigate() {
    const r = this.data.record;
    wx.openLocation({
      latitude: r.latitude,
      longitude: r.longitude,
      name: r.name,
      address: r.address,
      scale: 17,
    });
  },
  edit() {
    wx.navigateTo({
      url: "/pages/revise/revise?id=" + encodeURIComponent(this.id),
    });
  },
  preview(e) {
    wx.previewImage({
      current: e.currentTarget.dataset.src,
      urls: [e.currentTarget.dataset.src],
    });
  },
  async remove() {
    const response = await wx.showModal({
      title: "删除这份美食记忆？",
      content:
        "店铺、菜品和照片都会移除。若已共享，双方在此店的心愿与用餐记录也会清除。",
      confirmText: "删除",
      confirmColor: "#c45262",
    });
    if (!response.confirm) return;
    try {
      await api.call("delete", {
        id: this.id,
        version: this.data.record.version || 1,
      });
      wx.removeStorageSync("restaurants");
      wx.switchTab({ url: "/pages/map/map" });
    } catch (error) {
      api.error(error);
    }
  },
});
