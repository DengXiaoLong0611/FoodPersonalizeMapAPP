const api = require("../../services/api");
Page({
  data: {
    records: [],
    visible: [],
    count: 0,
    dishCount: 0,
    photoCount: 0,
    loading: true,
    error: "",
    query: "",
    nickname: "吃饭小朋友",
    avatar: "",
    avatarStatus: "",
    offline: false,
    loggedIn: false,
    character: "link",
    roleSaving: false,
  },
  onLoad() {
    this.dirty = false;
  },
  onShow() {
    this.load();
  },
  async onPullDownRefresh() {
    await this.load();
    wx.stopPullDownRefresh();
  },
  async load() {
    this.setData({ loading: true, error: "" });
    try {
      const identity = await api.call("login");
      if (!this.dirty) {
        const legacy = wx.getStorageSync("profile") || {};
        this.setData(
          identity.profile || {
            nickname: legacy.nickname || "吃饭小朋友",
            avatar: legacy.avatar || "",
          },
        );
      }
      this.setData({ loggedIn: true, character: api.character() });
      const result = await api.list();
      const records = result.records;
      this.setData({
        records,
        count: records.length,
        dishCount: records.reduce((n, r) => n + (r.dishes || []).length, 0),
        photoCount: records.reduce(
          (n, r) =>
            n +
            (r.photos || []).length +
            (r.menuPhotos || []).length +
            (r.dishes || []).reduce((s, d) => s + (d.photos || []).length, 0),
          0,
        ),
        offline: result.offline,
      });
      this.filter();
    } catch (error) {
      const records = wx.getStorageSync("restaurants");
      if (Array.isArray(records)) {
        this.setData({ records, count: records.length, offline: true });
        this.filter();
      }
      this.setData({ error: error.message });
    } finally {
      this.setData({ loading: false });
    }
  },
  privacy() {
    const fail = () => api.error(new Error("请在小程序资料页查看隐私保护指引"));
    if (wx.openPrivacyContract) wx.openPrivacyContract({ fail });
    else fail();
  },
  filter() {
    const q = this.data.query.trim();
    this.setData({
      visible: this.data.records.filter((r) =>
        [r.name, r.note, ...(r.dishes || []).map((d) => d.name)]
          .join(" ")
          .includes(q),
      ),
    });
  },
  search(e) {
    this.setData({ query: e.detail.value });
    this.filter();
  },
  open(e) {
    wx.navigateTo({
      url:
        "/pages/detail/detail?id=" +
        encodeURIComponent(e.currentTarget.dataset.id),
    });
  },
  add() {
    wx.switchTab({ url: "/pages/edit/edit" });
  },
  async chooseCharacter(e) {
    if (this.data.roleSaving) return;
    this.setData({ roleSaving: true });
    try {
      const character = e.currentTarget.dataset.character;
      await api.call("profile", { character });
      wx.setStorageSync("character", character);
      this.setData({ character });
    } catch (error) {
      api.error(error);
    } finally {
      this.setData({ roleSaving: false });
    }
  },
  nickname(e) {
    this.dirty = true;
    this.setData({ nickname: e.detail.value });
  },
  avatar(e) {
    this.dirty = true;
    this.setData({ avatar: e.detail.avatarUrl, avatarStatus: "" });
  },
  clearAvatar() {
    this.dirty = true;
    this.setData({ avatar: "", avatarStatus: "" });
  },
  async saveCard() {
    if (this.data.roleSaving) return;
    this.setData({ roleSaving: true });
    try {
      const { nickname, character } = this.data;
      let avatar = this.data.avatar;
      if (avatar && !avatar.startsWith("data:image/jpeg;base64,")) {
        avatar = await new Promise((resolve, reject) => {
          wx.createSelectorQuery()
            .in(this)
            .select("#portrait")
            .node((r) => {
              if (!r || !r.node) return reject(Error("画布未就绪"));
              const canvas = r.node,
                image = canvas.createImage();
              image.onerror = () => reject(Error("请重新选择头像"));
              image.onload = () => {
                try {
                  canvas.width = canvas.height = 128;
                  const side = Math.min(image.width, image.height);
                  canvas
                    .getContext("2d")
                    .drawImage(
                      image,
                      (image.width - side) / 2,
                      (image.height - side) / 2,
                      side,
                      side,
                      0,
                      0,
                      128,
                      128,
                    );
                  resolve(canvas.toDataURL("image/jpeg", 0.72));
                } catch (e) {
                  reject(e);
                }
              };
              image.src = avatar;
            })
            .exec();
        });
      }
      const card = await api.call("profile", { nickname, avatar, character });
      this.dirty = false;
      this.setData(card);
      wx.removeStorageSync("profile");
      wx.showToast({ title: "资料已同步" });
    } catch (e) {
      api.error(e);
    } finally {
      this.setData({ roleSaving: false });
    }
  },
});
