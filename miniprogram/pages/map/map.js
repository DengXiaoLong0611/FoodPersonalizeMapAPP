const api = require("../../services/api");
const d = require("../../utils/domain");
Page({
  data: {
    latitude: 22.5431,
    longitude: 114.0579,
    records: [],
    visible: [],
    markers: [],
    query: "",
    category: "全部",
    categories: ["全部", "粤菜", "火锅", "面馆", "小吃", "咖啡甜品", "其他"],
    location: null,
    offline: false,
    loading: true,
    error: "",
  },
  onShow() {
    this.setData({ character: api.character() });
    this.active = true;
    this.load();
  },
  onHide() {
    this.active = false;
  },
  onUnload() {
    this.active = false;
  },
  async onPullDownRefresh() {
    await this.load();
    wx.stopPullDownRefresh();
  },
  async load() {
    this.setData({ loading: true, error: "" });
    try {
      const result = await api.list();
      this.setData({
        records: result.records,
        offline: result.offline,
        character: api.character(),
      });
      this.filter();
    } catch (error) {
      this.setData({ error: error.message });
    } finally {
      this.setData({ loading: false });
    }
  },
  filter() {
    const query = this.data.query.trim().toLowerCase();
    const visible = this.data.records
      .filter(
        (r) =>
          (this.data.category === "全部" ||
            r.category === this.data.category) &&
          [
            r.name,
            r.note,
            ...(r.tags || []),
            ...(r.dishes || []).map((d) => d.name),
          ]
            .join(" ")
            .toLowerCase()
            .includes(query),
      )
      .map((r) => ({ ...r, meters: d.distance(this.data.location, r) }));
    visible.sort(
      (a, b) =>
        (a.meters === null ? Infinity : a.meters) -
        (b.meters === null ? Infinity : b.meters),
    );
    const items = visible.map((r) => ({
      ...r,
      distanceLabel: d.formatDistance(r.meters),
      likeLevel: d.likeLevel(r),
      dishLabel: (r.dishes || []).map((d) => d.name).join(" · "),
    }));
    this.markerIds = items.map((r) => r._id);
    this.setData({
      visible: items,
      markers: items.map((r, index) => ({
        id: index,
        latitude: r.latitude,
        longitude: r.longitude,
        width: 34,
        height: 42,
        iconPath: "/assets/pin.png",
        callout: {
          content: r.name,
          color: "#453e37",
          bgColor: "#ffe16c",
          padding: 8,
          borderRadius: 12,
          display: "ALWAYS",
        },
      })),
    });
  },
  search(e) {
    this.setData({ query: e.detail.value });
    this.filter();
  },
  category(e) {
    this.setData({ category: e.currentTarget.dataset.value });
    this.filter();
  },
  manualOrigin() {
    wx.navigateTo({
      url: "/pages/origin/origin",
      events: { selected: (point) => this.useOrigin(point) },
    });
  },
  useOrigin(position) {
    getApp().globalData.origin = {
      latitude: position.latitude,
      longitude: position.longitude,
    };
    this.setData({
      location: position,
      latitude: position.latitude,
      longitude: position.longitude,
      locationError: "",
    });
    this.filter();
  },
  locate() {
    if (this.locating) return;
    this.locating = true;
    wx.getLocation({
      type: "gcj02",
      success: (position) => {
        if (!this.active) return;
        this.useOrigin(position);
      },
      fail: () =>
        this.setData({
          locationError: "定位未开启，允许位置权限后可查看直线距离",
        }),
      complete: () => {
        this.locating = false;
      },
    });
  },
  permission() {
    wx.openSetting({});
  },
  marker(e) {
    const id = this.markerIds[e.detail.markerId];
    if (id) this.openId(id);
  },
  open(e) {
    this.openId(e.currentTarget.dataset.id);
  },
  openId(id) {
    wx.navigateTo({ url: "/pages/detail/detail?id=" + encodeURIComponent(id) });
  },
  add() {
    wx.switchTab({ url: "/pages/edit/edit" });
  },
});
