const api = require("../../services/api");
Page({
  data: { review: "", preview: "", busy: false },
  onLoad() {
    this.getOpenerEventChannel().on("meal", ({ id, session, name, visit }) => {
      const today = new Date(Date.now() + 28800000).toISOString().slice(0, 10);
      this.setData({
        id,
        session,
        name,
        today,
        date: visit ? visit.date : today,
        review: visit ? visit.review : "",
        existing: !!(visit && visit.hasPhoto),
        editing: !!visit,
      });
    });
  },
  input(e) {
    this.setData({ review: e.detail.value });
  },
  dateChange(e) {
    this.setData({ date: e.detail.value });
  },
  removePhoto() {
    this.photo = "";
    this.setData({ preview: "", existing: false });
  },
  onReady() {
    wx.createSelectorQuery()
      .in(this)
      .select("#thumb")
      .node((r) => {
        this.canvas = r && r.node;
      })
      .exec();
  },
  choose() {
    wx.chooseMedia({
      count: 1,
      mediaType: ["image"],
      success: ({ tempFiles }) => {
        try {
          const canvas = this.canvas;
          if (!canvas) throw Error("画布尚未就绪，请稍后重试");
          const image = canvas.createImage();
          image.onload = () => {
            try {
              const ratio = Math.min(
                1,
                240 / Math.max(image.width, image.height),
              );
              canvas.width = Math.max(1, Math.round(image.width * ratio));
              canvas.height = Math.max(1, Math.round(image.height * ratio));
              canvas
                .getContext("2d")
                .drawImage(image, 0, 0, canvas.width, canvas.height);
              const preview = canvas.toDataURL("image/jpeg", 0.65);
              const photo = preview.split(",")[1];
              if (!photo || photo.length > 48000 || !photo.startsWith("/9j/"))
                throw Error("请选择更小的照片");
              this.photo = photo;
              this.setData({ preview });
            } catch (e) {
              api.error(e);
            } finally {
              this.setData({ busy: false });
            }
          };
          image.onerror = () => {
            this.setData({ busy: false });
            api.error(Error("照片读取失败"));
          };
          this.setData({ busy: true });
          image.src = tempFiles[0].tempFilePath;
        } catch (e) {
          this.setData({ busy: false });
          api.error(e);
        }
      },
      fail: (e) => {
        if (!/cancel/.test(e.errMsg || "")) api.error(Error("无法选择照片"));
      },
    });
  },
  remove() {
    wx.showModal({
      title: "删除我的用餐记录？",
      content: "搭子的记录不受影响。",
      success: (r) => {
        if (r.confirm) this.submit(true);
      },
    });
  },
  save() {
    this.submit(false);
  },
  async submit(remove) {
    if (this.data.busy) return;
    const { session, id, date, review } = this.data;
    this.setData({ busy: true });
    try {
      const fields = { op: "visit", session, id, date, review, remove };
      if (this.photo !== undefined) fields.photo = this.photo;
      await api.call("pair", fields);
      wx.navigateBack();
    } catch (e) {
      api.error(e);
    } finally {
      this.setData({ busy: false });
    }
  },
});
