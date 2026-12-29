const pair = require("../cloudfunctions/api/pair");
module.exports = function fixture() {
  const rows = new Map();
  function collection(name) {
    return {
      doc(id) {
        const key = name + "/" + id;
        return {
          get: async () => ({ data: structuredClone(rows.get(key)) }),
          set: async ({ data }) =>
            rows.set(key, { ...structuredClone(data), _id: id }),
          remove: async () => rows.delete(key),
        };
      },
      where(filter) {
        const list = [...rows.entries()]
          .filter(([key]) => key.startsWith(name + "/"))
          .map(([, value]) => value)
          .filter(
            (r) =>
              r._openid === filter._openid &&
              (!filter._id || filter._id.includes(r._id)),
          );
        return {
          field() {
            return this;
          },
          orderBy() {
            return this;
          },
          skip(n) {
            list.splice(0, n);
            return this;
          },
          limit(n) {
            return { get: async () => ({ data: list.slice(0, n) }) };
          },
        };
      },
    };
  }
  const db = {
    collection,
    command: { in: (ids) => ids },
    runTransaction: (fn) => fn({ collection }),
  };
  const run = (user, op, fields = {}) =>
    pair(db, async (ref) => (await ref.get()).data, user, { op, ...fields });
  const bind = async (a, b) => {
    const { code } = await run(a, "invite");
    await run(b, "accept", { code });
    return (await run(a, "view")).session;
  };
  return { db, run, bind, rows, store: collection("restaurants") };
};
