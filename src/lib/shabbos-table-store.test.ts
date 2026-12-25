// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import {
  earlierLists,
  readTable,
  reorderVisible,
  TABLE_DAMAGED_KEY,
  TABLE_KEY_V1,
  TABLE_KEY_V2,
  writeTableList,
  restoreReplaced,
  tableWeekKey,
  type SavedList,
} from "./shabbos-table-store";

class FakeStorage {
  data = new Map<string, string>();
  failReads = false;
  failWrites = new Set<string>();
  getItem(key: string) {
    if (this.failReads) throw new Error("SecurityError");
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.failWrites.has(key)) throw new Error("QuotaExceededError");
    this.data.set(key, value);
  }
  removeItem(key: string) {
    if (this.failWrites.has(key)) throw new Error("QuotaExceededError");
    this.data.delete(key);
  }
}

const list = (week: string, ids: string[], updatedAt = 1): SavedList => ({
  week,
  label: week.toUpperCase(),
  updatedAt,
  items: ids.map((id) => ({ id, title: "Title " + id, pages: 2 })),
});
const idsOf = (storage: FakeStorage, week: string) =>
  readTable(storage)
    .lists.find((entry) => entry.week === week)
    ?.items.map((item) => item.id);

let storage: FakeStorage;
beforeEach(() => {
  storage = new FakeStorage();
});

describe("saved lists across weeks", () => {
  it("keeps last week's list when this week gets a selection", () => {
    writeTableList(storage, list("vayigash-5787", ["a", "b"], 1));
    writeTableList(storage, list("vayechi-5787", ["c"], 2));
    expect(idsOf(storage, "vayigash-5787")).toEqual(["a", "b"]);
    expect(idsOf(storage, "vayechi-5787")).toEqual(["c"]);
    expect(earlierLists(readTable(storage).lists, "vayechi-5787").map((l) => l.week)).toEqual([
      "vayigash-5787",
    ]);
  });

  it("lists earlier weeks newest first and leaves out the week on screen", () => {
    writeTableList(storage, list("w1", ["a"], 10));
    writeTableList(storage, list("w2", ["b"], 30));
    writeTableList(storage, list("w3", ["c"], 20));
    expect(earlierLists(readTable(storage).lists, "w1").map((l) => l.week)).toEqual(["w2", "w3"]);
  });

  it("keeps every list for a large history", () => {
    const ids = Array.from({ length: 40 }, (_, i) => "id-" + i);
    for (let week = 0; week < 60; week += 1)
      writeTableList(storage, list("week-" + week, ids, week));
    const { lists } = readTable(storage);
    expect(lists).toHaveLength(60);
    expect(lists.every((entry) => entry.items.length === 40)).toBe(true);
  });
});

describe("data saved by the earlier format", () => {
  it("imports the old record and keeps it when a new week is used", () => {
    storage.data.set(
      TABLE_KEY_V1,
      JSON.stringify({ week: "vayigash-5787", ids: ["a", "b", "a", 7] }),
    );
    expect(idsOf(storage, "vayigash-5787")).toEqual(["a", "b"]);
    writeTableList(storage, list("vayechi-5787", ["c"]));
    expect(idsOf(storage, "vayigash-5787")).toEqual(["a", "b"]);
  });

  it("keeps writing the old record so a rollback still finds the current list", () => {
    writeTableList(storage, list("vayechi-5787", ["c", "d"]));
    expect(JSON.parse(storage.data.get(TABLE_KEY_V1)!)).toEqual({
      week: "vayechi-5787",
      ids: ["c", "d"],
    });
  });

  it("takes a change made by a tab still running the earlier code", () => {
    writeTableList(storage, list("vayechi-5787", ["a"]));
    storage.data.set(TABLE_KEY_V1, JSON.stringify({ week: "vayechi-5787", ids: ["a", "z"] }));
    expect(idsOf(storage, "vayechi-5787")).toEqual(["a", "z"]);
    expect(readTable(storage).lists[0]!.items[0]!.title).toBe("Title a");
  });

  it("does not let a stale old record override a newer list when its write failed", () => {
    writeTableList(storage, list("vayechi-5787", ["a"]));
    storage.failWrites.add(TABLE_KEY_V1);
    expect(writeTableList(storage, list("vayechi-5787", ["a", "b"]))).toBe(false);
    expect(idsOf(storage, "vayechi-5787")).toEqual(["a", "b"]);
  });

  it("does not revive a cleared list when removing the old record fails", () => {
    writeTableList(storage, list("vayechi-5787", ["a"]));
    storage.failWrites.add(TABLE_KEY_V1);
    writeTableList(storage, list("vayechi-5787", []));
    expect(idsOf(storage, "vayechi-5787")).toBeUndefined();
  });
});

describe("clearing", () => {
  it("removes only the week that was cleared", () => {
    writeTableList(storage, list("w1", ["a"]));
    writeTableList(storage, list("w2", ["b"]));
    writeTableList(storage, list("w1", []));
    expect(idsOf(storage, "w1")).toBeUndefined();
    expect(idsOf(storage, "w2")).toEqual(["b"]);
    expect(JSON.parse(storage.data.get(TABLE_KEY_V1)!).week).toBe("w2");
    writeTableList(storage, list("w2", []));
    expect(storage.data.has(TABLE_KEY_V1)).toBe(false);
  });
});

describe("damaged or blocked storage", () => {
  it.each([["not json{"], ["null"], ['{"lists":5}'], ["[1,2]"]])(
    "sets aside unreadable data: %s",
    (raw) => {
      storage.data.set(TABLE_KEY_V2, raw);
      expect(readTable(storage)).toEqual({ lists: [], status: "damaged" });
      expect(storage.data.get(TABLE_DAMAGED_KEY)).toBe(raw);
    },
  );

  it("keeps the readable lists when one entry is damaged", () => {
    const raw = JSON.stringify({
      version: 2,
      lists: [list("good", ["a"]), { week: "bad", items: "x" }, null],
    });
    storage.data.set(TABLE_KEY_V2, raw);
    const snapshot = readTable(storage);
    expect(snapshot.status).toBe("damaged");
    expect(snapshot.lists.map((l) => l.week)).toEqual(["good"]);
    expect(storage.data.get(TABLE_DAMAGED_KEY)).toBe(raw);
  });

  it("reports unavailable storage without throwing", () => {
    storage.failReads = true;
    expect(readTable(storage)).toEqual({ lists: [], status: "unavailable" });
    expect(writeTableList(storage, list("w1", ["a"]))).toBe(false);
  });

  it("leaves saved data intact when the browser refuses a write", () => {
    writeTableList(storage, list("w1", ["a"]));
    const before = storage.data.get(TABLE_KEY_V2);
    storage.failWrites.add(TABLE_KEY_V2);
    expect(writeTableList(storage, list("w2", ["b"]))).toBe(false);
    expect(storage.data.get(TABLE_KEY_V2)).toBe(before);
  });
});

describe("reordering with a publication that is not on screen", () => {
  it("moves the visible ones and leaves the hidden one where it was", () => {
    const saved = ["a", "gone", "b", "c"].map((id) => ({ id }));
    expect(reorderVisible(saved, ["a", "b", "c"], 1, -1).map((i) => i.id)).toEqual([
      "b",
      "gone",
      "a",
      "c",
    ]);
    expect(reorderVisible(saved, ["a", "b", "c"], 0, -1).map((i) => i.id)).toEqual([
      "a",
      "gone",
      "b",
      "c",
    ]);
  });
});

describe("the collection a list belongs to", () => {
  it("keeps the earlier key format for every ordinary week", () => {
    expect(tableWeekKey("Vayechi", 5787)).toBe("vayechi-5787");
    expect(tableWeekKey("Vayakhel-Pekudei", 5787)).toBe("vayakhel-pekudei-5787");
    expect(tableWeekKey("Chanukah", 5787)).toBe("chanukah-5787");
  });

  it("shares one list across the Sukkos season, which the homepage shows as one collection", () => {
    const keys = ["Sukkos", "Shemini Atzeres", "Shmini Atzeres", "Simchas Torah"].map((name) => tableWeekKey(name, 5788));
    expect(new Set(keys)).toEqual(new Set(["sukkos-5788"]));
  });
});

describe("the list a shared link replaced", () => {
  const withBackup = { ...list("w1", ["c"]), replaced: { items: [{ id: "a" }, { id: "b" }], by: ["c"] } };

  it("stays stored through later changes until it is restored or cleared", () => {
    writeTableList(storage, withBackup);
    writeTableList(storage, list("w1", ["c", "d"], 2));
    expect(readTable(storage).lists[0]!.replaced).toEqual(withBackup.replaced);
    writeTableList(storage, { ...list("w1", ["a", "b"], 3), replaced: null });
    expect(readTable(storage).lists[0]!.replaced).toBeUndefined();
  });

  it("restores the reader's list and keeps what they added since", () => {
    expect(restoreReplaced([{ id: "c" }, { id: "d" }], withBackup.replaced).map((i) => i.id)).toEqual(["a", "b", "d"]);
  });
});
