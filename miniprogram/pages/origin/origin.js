Page({
  data: { latitude: 22.5431, longitude: 114.0579 },
  pick(e) {
    const { latitude, longitude } = e.detail;
    this.setData({ latitude, longitude });
  },
  done() {
    wx.createMapContext("origin", this).getCenterLocation({
      success: ({ latitude, longitude }) => {
        const channel = this.getOpenerEventChannel();
        wx.navigateBack({
          success: () => channel.emit("selected", { latitude, longitude }),
        });
      },
      fail: () => wx.showToast({ title: "请重新选点", icon: "none" }),
    });
  },
});
